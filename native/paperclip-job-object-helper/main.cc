#define WIN32_LEAN_AND_MEAN
#define NOMINMAX

#include <windows.h>
#include <bcrypt.h>

#include <array>
#include <cctype>
#include <cstdint>
#include <cstring>
#include <string>
#include <string_view>
#include <vector>

#pragma comment(lib, "bcrypt.lib")

namespace {

constexpr std::uint16_t kFrameVersion = 1;
constexpr std::size_t kMaxFrameBytes = 1024;
constexpr wchar_t kRuntimeManifestFileName[] = L"paperclip-runtime-manifest.json";
constexpr DWORD kManifestMaxBytes = 8U * 1024U * 1024U;
constexpr DWORD kGracefulTreeWaitMs = 30U * 1000U;
constexpr DWORD kForcedTreeWaitMs = 10U * 1000U;

constexpr char kProtocolContractJson[] = R"githave({
  "schemaVersion": 1,
  "frameMagic": "GHPJ",
  "frameVersion": 1,
  "maxFrameBytes": 1024,
  "runtimeEntryIds": ["postgres", "sidecar"],
  "fields": [
    "protocolVersion",
    "runtimeEntryId",
    "port",
    "sessionId",
    "launchNonce",
    "runtimeManifestDigest",
    "userDataVolumeSerial",
    "userDataFileId",
    "controlHandle",
    "secretPipeHandle"
  ]
})githave";

enum class RuntimeEntryId : std::uint32_t {
  kPostgres = 1,
  kSidecar = 2,
};

enum class ResponseKind : std::uint16_t {
  kProcessIdentity = 1,
  kConfirmedExit = 2,
  kFailure = 3,
};

#pragma pack(push, 1)
struct LaunchFrameV1 {
  char magic[4];
  std::uint16_t protocolVersion;
  std::uint16_t reserved;
  std::uint32_t frameBytes;
  std::uint32_t runtimeEntryId;
  std::uint32_t port;
  char sessionId[37];
  char launchNonce[65];
  char runtimeManifestDigest[65];
  std::uint64_t userDataVolumeSerial;
  char userDataFileId[33];
  std::uint64_t controlHandle;
  std::uint64_t secretPipeHandle;
};

struct ResponseFrameV1 {
  char magic[4];
  std::uint16_t protocolVersion;
  std::uint16_t responseKind;
  std::uint32_t frameBytes;
  std::uint32_t runtimeEntryId;
  std::uint32_t processId;
  std::uint64_t startTime;
  std::uint32_t exitCode;
  std::uint32_t errorCode;
  std::uint32_t confirmedExit;
};
#pragma pack(pop)

static_assert(sizeof(LaunchFrameV1) <= kMaxFrameBytes);
static_assert(sizeof(ResponseFrameV1) <= kMaxFrameBytes);

struct ProcessIdentity {
  DWORD processId;
  ULONGLONG startTime;
};

struct ManifestBytes {
  std::vector<unsigned char> bytes;
  std::wstring helperDirectory;
};

struct ControlWatchContext {
  HANDLE controlHandle;
  HANDLE jobHandle;
  HANDLE mainClosedEvent;
};

HANDLE HandleFromWire(std::uint64_t value) {
  return reinterpret_cast<HANDLE>(static_cast<std::uintptr_t>(value));
}

bool ReadExact(HANDLE handle, void* destination, DWORD bytes) {
  auto* cursor = static_cast<unsigned char*>(destination);
  DWORD remaining = bytes;
  while (remaining > 0) {
    DWORD read = 0;
    if (!ReadFile(handle, cursor, remaining, &read, nullptr) || read == 0) return false;
    cursor += read;
    remaining -= read;
  }
  return true;
}

bool WriteExact(HANDLE handle, const void* source, DWORD bytes) {
  const auto* cursor = static_cast<const unsigned char*>(source);
  DWORD remaining = bytes;
  while (remaining > 0) {
    DWORD written = 0;
    if (!WriteFile(handle, cursor, remaining, &written, nullptr) || written == 0) return false;
    cursor += written;
    remaining -= written;
  }
  return true;
}

bool ValidateLowerHex(const char* value, std::size_t length) {
  if (value[length] != '\0') return false;
  unsigned char aggregate = 0;
  for (std::size_t index = 0; index < length; ++index) {
    const char character = value[index];
    if (!((character >= '0' && character <= '9') ||
          (character >= 'a' && character <= 'f'))) {
      return false;
    }
    aggregate |= static_cast<unsigned char>(character);
  }
  return aggregate != 0;
}

bool ValidateClosedSessionId(const char (&value)[37]) {
  if (value[36] != '\0') return false;
  for (std::size_t index = 0; index < 36; ++index) {
    const bool separator = index == 8 || index == 13 || index == 18 || index == 23;
    if (separator) {
      if (value[index] != '-') return false;
      continue;
    }
    const char character = value[index];
    if (!((character >= '0' && character <= '9') ||
          (character >= 'a' && character <= 'f'))) {
      return false;
    }
  }
  return true;
}

bool ValidateInheritedHandle(std::uint64_t wireValue) {
  HANDLE handle = HandleFromWire(wireValue);
  if (handle == nullptr || handle == INVALID_HANDLE_VALUE) return false;
  DWORD flags = 0;
  if (!GetHandleInformation(handle, &flags) || (flags & HANDLE_FLAG_INHERIT) == 0) return false;
  return GetFileType(handle) == FILE_TYPE_PIPE;
}

bool IsFixedRuntimeEntry(std::uint32_t value) {
  return value == static_cast<std::uint32_t>(RuntimeEntryId::kPostgres) ||
         value == static_cast<std::uint32_t>(RuntimeEntryId::kSidecar);
}

bool ValidateLaunchFrame(const LaunchFrameV1& frame, HANDLE bootstrapHandle) {
  if (std::memcmp(frame.magic, "GHPJ", 4) != 0) return false;
  if (frame.frameBytes == sizeof(LaunchFrameV1) &&
      frame.protocolVersion == kFrameVersion && frame.reserved == 0 &&
      IsFixedRuntimeEntry(frame.runtimeEntryId) && frame.port > 0 && frame.port <= 65535 &&
      ValidateClosedSessionId(frame.sessionId) && ValidateLowerHex(frame.launchNonce, 64) &&
      ValidateLowerHex(frame.runtimeManifestDigest, 64) && frame.userDataVolumeSerial != 0 &&
      ValidateLowerHex(frame.userDataFileId, 32) &&
      ValidateInheritedHandle(frame.controlHandle) &&
      ValidateInheritedHandle(frame.secretPipeHandle) &&
      frame.controlHandle != frame.secretPipeHandle) {
    return HandleFromWire(frame.controlHandle) == bootstrapHandle;
  }
  return false;
}

bool GetHelperDirectory(std::wstring* directory) {
  std::array<wchar_t, 32768> buffer{};
  const DWORD length = GetModuleFileNameW(nullptr, buffer.data(), static_cast<DWORD>(buffer.size()));
  if (length == 0 || length >= buffer.size()) return false;
  std::wstring executable(buffer.data(), length);
  const std::size_t separator = executable.find_last_of(L"\\/");
  if (separator == std::wstring::npos || separator == 0) return false;
  *directory = executable.substr(0, separator);
  return true;
}

bool ReadVerifiedLocationManifest(ManifestBytes* manifest) {
  if (!GetHelperDirectory(&manifest->helperDirectory)) return false;
  const std::wstring manifestPath =
      manifest->helperDirectory + L"\\" + kRuntimeManifestFileName;
  HANDLE file = CreateFileW(manifestPath.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr,
                            OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL | FILE_FLAG_OPEN_REPARSE_POINT,
                            nullptr);
  if (file == INVALID_HANDLE_VALUE) return false;

  FILE_ATTRIBUTE_TAG_INFO tag{};
  LARGE_INTEGER size{};
  const bool safeFile =
      GetFileInformationByHandleEx(file, FileAttributeTagInfo, &tag, sizeof(tag)) &&
      (tag.FileAttributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)) == 0 &&
      GetFileSizeEx(file, &size) && size.QuadPart > 0 && size.QuadPart <= kManifestMaxBytes;
  if (!safeFile) {
    CloseHandle(file);
    return false;
  }

  manifest->bytes.resize(static_cast<std::size_t>(size.QuadPart));
  const bool read = ReadExact(file, manifest->bytes.data(), static_cast<DWORD>(manifest->bytes.size()));
  CloseHandle(file);
  return read;
}

bool Sha256(const std::vector<unsigned char>& bytes, std::array<unsigned char, 32>* digest) {
  BCRYPT_ALG_HANDLE algorithm = nullptr;
  BCRYPT_HASH_HANDLE hash = nullptr;
  DWORD objectBytes = 0;
  DWORD resultBytes = 0;
  std::vector<unsigned char> object;
  bool success = false;

  if (!BCRYPT_SUCCESS(BCryptOpenAlgorithmProvider(&algorithm, BCRYPT_SHA256_ALGORITHM, nullptr, 0)))
    goto cleanup;
  if (!BCRYPT_SUCCESS(BCryptGetProperty(algorithm, BCRYPT_OBJECT_LENGTH,
                                        reinterpret_cast<PUCHAR>(&objectBytes),
                                        sizeof(objectBytes), &resultBytes, 0)) ||
      resultBytes != sizeof(objectBytes) || objectBytes == 0)
    goto cleanup;
  object.resize(objectBytes);
  if (!BCRYPT_SUCCESS(BCryptCreateHash(algorithm, &hash, object.data(), objectBytes, nullptr, 0, 0)))
    goto cleanup;
  if (!BCRYPT_SUCCESS(BCryptHashData(hash, const_cast<PUCHAR>(bytes.data()),
                                     static_cast<ULONG>(bytes.size()), 0)))
    goto cleanup;
  if (!BCRYPT_SUCCESS(BCryptFinishHash(hash, digest->data(),
                                       static_cast<ULONG>(digest->size()), 0)))
    goto cleanup;
  success = true;

cleanup:
  if (hash != nullptr) BCryptDestroyHash(hash);
  if (algorithm != nullptr) BCryptCloseAlgorithmProvider(algorithm, 0);
  SecureZeroMemory(object.data(), object.size());
  return success;
}

bool DecodeLowerHexDigest(const char* encoded, std::array<unsigned char, 32>* digest) {
  if (!ValidateLowerHex(encoded, 64)) return false;
  for (std::size_t index = 0; index < digest->size(); ++index) {
    const auto nibble = [](char character) -> unsigned char {
      return character <= '9' ? static_cast<unsigned char>(character - '0')
                              : static_cast<unsigned char>(character - 'a' + 10);
    };
    (*digest)[index] = static_cast<unsigned char>((nibble(encoded[index * 2]) << 4U) |
                                                  nibble(encoded[index * 2 + 1]));
  }
  return true;
}

bool ConstantTimeEqual(const std::array<unsigned char, 32>& left,
                       const std::array<unsigned char, 32>& right) {
  unsigned char difference = 0;
  for (std::size_t index = 0; index < left.size(); ++index) {
    difference |= static_cast<unsigned char>(left[index] ^ right[index]);
  }
  return difference == 0;
}

bool VerifyManifestDigest(const std::vector<unsigned char>& manifestBytes,
                          const char (&expectedHex)[65]) {
  std::array<unsigned char, 32> actual{};
  std::array<unsigned char, 32> expected{};
  return Sha256(manifestBytes, &actual) && DecodeLowerHexDigest(expectedHex, &expected) &&
         ConstantTimeEqual(actual, expected);
}

bool FindUniqueJsonStringValue(const std::vector<unsigned char>& bytes, std::string_view key,
                               std::string* value) {
  const std::string source(bytes.begin(), bytes.end());
  const std::string token = "\"" + std::string(key) + "\"";
  const std::size_t keyPosition = source.find(token);
  if (keyPosition == std::string::npos || source.find(token, keyPosition + token.size()) !=
                                              std::string::npos)
    return false;
  std::size_t cursor = keyPosition + token.size();
  while (cursor < source.size() && std::isspace(static_cast<unsigned char>(source[cursor])))
    ++cursor;
  if (cursor >= source.size() || source[cursor++] != ':') return false;
  while (cursor < source.size() && std::isspace(static_cast<unsigned char>(source[cursor])))
    ++cursor;
  if (cursor >= source.size() || source[cursor++] != '"') return false;
  const std::size_t start = cursor;
  while (cursor < source.size() && source[cursor] != '"') {
    const unsigned char character = static_cast<unsigned char>(source[cursor]);
    if (character < 0x20 || character >= 0x80 || character == '\\') return false;
    ++cursor;
  }
  if (cursor >= source.size() || cursor == start) return false;
  *value = source.substr(start, cursor - start);
  return true;
}

bool IsClosedRelativeExecutable(std::string_view relative) {
  if (relative.empty() || relative.size() > 512 || relative.front() == '/' ||
      relative.front() == '\\' || relative.find(':') != std::string_view::npos)
    return false;
  std::size_t segmentStart = 0;
  for (std::size_t index = 0; index <= relative.size(); ++index) {
    const bool boundary = index == relative.size() || relative[index] == '/' || relative[index] == '\\';
    if (!boundary) {
      const unsigned char character = static_cast<unsigned char>(relative[index]);
      if (!(std::isalnum(character) || character == '.' || character == '_' || character == '-'))
        return false;
      continue;
    }
    const std::string_view segment = relative.substr(segmentStart, index - segmentStart);
    if (segment.empty() || segment == "." || segment == "..") return false;
    segmentStart = index + 1;
  }
  constexpr std::string_view suffix = ".exe";
  return relative.size() > suffix.size() &&
         relative.substr(relative.size() - suffix.size()) == suffix;
}

bool Utf8AsciiToWide(std::string_view input, std::wstring* output) {
  output->clear();
  output->reserve(input.size());
  for (char character : input) output->push_back(static_cast<wchar_t>(character));
  return true;
}

bool ResolveFixedRuntimeEntry(const std::vector<unsigned char>& manifestBytes,
                              const std::wstring& helperDirectory,
                              std::uint32_t runtimeEntryId, std::wstring* executable) {
  const std::string_view key =
      runtimeEntryId == static_cast<std::uint32_t>(RuntimeEntryId::kPostgres) ? "postgres"
                                                                              : "sidecar";
  std::string relative;
  if (!FindUniqueJsonStringValue(manifestBytes, key, &relative) ||
      !IsClosedRelativeExecutable(relative))
    return false;

  std::wstring wideRelative;
  if (!Utf8AsciiToWide(relative, &wideRelative)) return false;
  for (wchar_t& character : wideRelative) {
    if (character == L'/') character = L'\\';
  }
  const std::wstring candidate = helperDirectory + L"\\" + wideRelative;
  std::array<wchar_t, 32768> canonical{};
  const DWORD length = GetFullPathNameW(candidate.c_str(), static_cast<DWORD>(canonical.size()),
                                        canonical.data(), nullptr);
  if (length == 0 || length >= canonical.size()) return false;
  const std::wstring prefix = helperDirectory + L"\\";
  if (length <= prefix.size() || _wcsnicmp(canonical.data(), prefix.c_str(), prefix.size()) != 0)
    return false;

  HANDLE file = CreateFileW(canonical.data(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING,
                            FILE_ATTRIBUTE_NORMAL | FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
  if (file == INVALID_HANDLE_VALUE) return false;
  FILE_ATTRIBUTE_TAG_INFO tag{};
  const bool safe = GetFileInformationByHandleEx(file, FileAttributeTagInfo, &tag, sizeof(tag)) &&
                    (tag.FileAttributes &
                     (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)) == 0;
  CloseHandle(file);
  if (!safe) return false;
  executable->assign(canonical.data(), length);
  return true;
}

std::wstring AsciiToWide(const char* value) {
  std::wstring result;
  while (*value != '\0') result.push_back(static_cast<wchar_t>(*value++));
  return result;
}

void AppendEnvironment(std::wstring* block, std::wstring_view key, std::wstring_view value) {
  block->append(key);
  block->push_back(L'=');
  block->append(value);
  block->push_back(L'\0');
}

std::wstring BuildClosedEnvironment(const LaunchFrameV1& frame) {
  std::wstring block;
  AppendEnvironment(&block, L"GITHAVE_PAPERCLIP_CONTROL_PROTOCOL", L"1");
  AppendEnvironment(&block, L"GITHAVE_PAPERCLIP_PORT", std::to_wstring(frame.port));
  AppendEnvironment(&block, L"GITHAVE_PAPERCLIP_SECRET_PIPE_HANDLE",
                    std::to_wstring(frame.secretPipeHandle));
  AppendEnvironment(&block, L"GITHAVE_PAPERCLIP_SESSION_ID", AsciiToWide(frame.sessionId));
  block.push_back(L'\0');
  return block;
}

bool GetStartTime(HANDLE process, ULONGLONG* startTime) {
  FILETIME creation{};
  FILETIME exit{};
  FILETIME kernel{};
  FILETIME user{};
  if (!GetProcessTimes(process, &creation, &exit, &kernel, &user)) return false;
  ULARGE_INTEGER value{};
  value.LowPart = creation.dwLowDateTime;
  value.HighPart = creation.dwHighDateTime;
  *startTime = value.QuadPart;
  return true;
}

ResponseFrameV1 MakeResponse(ResponseKind kind, std::uint32_t runtimeEntryId) {
  ResponseFrameV1 response{};
  std::memcpy(response.magic, "GHPJ", 4);
  response.protocolVersion = kFrameVersion;
  response.responseKind = static_cast<std::uint16_t>(kind);
  response.frameBytes = sizeof(response);
  response.runtimeEntryId = runtimeEntryId;
  return response;
}

bool WriteProcessIdentityFrame(HANDLE controlHandle, std::uint32_t runtimeEntryId,
                               const ProcessIdentity& identity) {
  ResponseFrameV1 response = MakeResponse(ResponseKind::kProcessIdentity, runtimeEntryId);
  response.processId = identity.processId;
  response.startTime = identity.startTime;
  return WriteExact(controlHandle, &response, sizeof(response));
}

bool WriteConfirmedExitFrame(HANDLE controlHandle, std::uint32_t runtimeEntryId,
                             const ProcessIdentity& identity, DWORD exitCode) {
  ResponseFrameV1 response = MakeResponse(ResponseKind::kConfirmedExit, runtimeEntryId);
  response.processId = identity.processId;
  response.startTime = identity.startTime;
  response.exitCode = exitCode;
  response.confirmedExit = 1;
  return WriteExact(controlHandle, &response, sizeof(response));
}

void WriteFailureFrame(HANDLE controlHandle, std::uint32_t runtimeEntryId, DWORD errorCode) {
  ResponseFrameV1 response = MakeResponse(ResponseKind::kFailure, runtimeEntryId);
  response.errorCode = errorCode;
  WriteExact(controlHandle, &response, sizeof(response));
}

bool ConfigureKillOnClose(HANDLE jobHandle) {
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits{};
  limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
  return SetInformationJobObject(jobHandle, JobObjectExtendedLimitInformation, &limits,
                                 sizeof(limits)) != FALSE;
}

bool WaitForJobEmpty(HANDLE jobHandle, DWORD timeoutMs) {
  const ULONGLONG deadline = GetTickCount64() + timeoutMs;
  for (;;) {
    JOBOBJECT_BASIC_ACCOUNTING_INFORMATION accounting{};
    if (!QueryInformationJobObject(jobHandle, JobObjectBasicAccountingInformation, &accounting,
                                   sizeof(accounting), nullptr))
      return false;
    if (accounting.ActiveProcesses == 0) return true;
    if (GetTickCount64() >= deadline) return false;
    Sleep(10);
  }
}

DWORD WINAPI WatchMainControl(void* rawContext) {
  auto* context = static_cast<ControlWatchContext*>(rawContext);
  unsigned char unexpected = 0;
  DWORD read = 0;
  const BOOL result = ReadFile(context->controlHandle, &unexpected, 1, &read, nullptr);
  if (!result || read != 0) {
    SetEvent(context->mainClosedEvent);
    TerminateJobObject(context->jobHandle, ERROR_BROKEN_PIPE);
  }
  return 0;
}

int RunLaunch(const LaunchFrameV1& frame, HANDLE controlHandle) {
  ManifestBytes manifest;
  if (!ReadVerifiedLocationManifest(&manifest) ||
      !VerifyManifestDigest(manifest.bytes, frame.runtimeManifestDigest)) {
    WriteFailureFrame(controlHandle, frame.runtimeEntryId, ERROR_INVALID_DATA);
    return 20;
  }

  std::wstring executable;
  if (!ResolveFixedRuntimeEntry(manifest.bytes, manifest.helperDirectory, frame.runtimeEntryId,
                                &executable)) {
    WriteFailureFrame(controlHandle, frame.runtimeEntryId, ERROR_FILE_NOT_FOUND);
    return 21;
  }

  HANDLE jobHandle = CreateJobObjectW(nullptr, nullptr);
  if (jobHandle == nullptr || !ConfigureKillOnClose(jobHandle)) {
    const DWORD error = GetLastError();
    if (jobHandle != nullptr) CloseHandle(jobHandle);
    WriteFailureFrame(controlHandle, frame.runtimeEntryId, error);
    return 22;
  }

  SIZE_T attributeBytes = 0;
  InitializeProcThreadAttributeList(nullptr, 1, 0, &attributeBytes);
  auto* attributes = static_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(
      HeapAlloc(GetProcessHeap(), HEAP_ZERO_MEMORY, attributeBytes));
  STARTUPINFOEXW startup{};
  startup.StartupInfo.cb = sizeof(startup);
  startup.lpAttributeList = attributes;
  HANDLE secretPipeHandle = HandleFromWire(frame.secretPipeHandle);
  const bool attributeListInitialized =
      attributes != nullptr && attributeBytes > 0 &&
      InitializeProcThreadAttributeList(attributes, 1, 0, &attributeBytes) != FALSE;
  const bool attributesReady =
      attributeListInitialized &&
      UpdateProcThreadAttribute(attributes, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
                                &secretPipeHandle, sizeof(secretPipeHandle), nullptr, nullptr) != FALSE;
  if (!attributesReady) {
    const DWORD error = GetLastError();
    if (attributeListInitialized) DeleteProcThreadAttributeList(attributes);
    if (attributes != nullptr) HeapFree(GetProcessHeap(), 0, attributes);
    CloseHandle(jobHandle);
    WriteFailureFrame(controlHandle, frame.runtimeEntryId, error);
    return 23;
  }

  std::wstring environment = BuildClosedEnvironment(frame);
  PROCESS_INFORMATION process{};
  const BOOL created = CreateProcessW(
      executable.c_str(), nullptr, nullptr, nullptr, TRUE,
      CREATE_SUSPENDED | CREATE_UNICODE_ENVIRONMENT | EXTENDED_STARTUPINFO_PRESENT |
          CREATE_NO_WINDOW,
      environment.data(), manifest.helperDirectory.c_str(), &startup.StartupInfo, &process);
  DeleteProcThreadAttributeList(attributes);
  HeapFree(GetProcessHeap(), 0, attributes);
  SecureZeroMemory(environment.data(), environment.size() * sizeof(wchar_t));
  if (!created) {
    const DWORD error = GetLastError();
    CloseHandle(jobHandle);
    WriteFailureFrame(controlHandle, frame.runtimeEntryId, error);
    return 24;
  }

  if (!AssignProcessToJobObject(jobHandle, process.hProcess)) {
    const DWORD error = GetLastError();
    TerminateProcess(process.hProcess, error);
    WaitForSingleObject(process.hProcess, kForcedTreeWaitMs);
    CloseHandle(process.hThread);
    CloseHandle(process.hProcess);
    CloseHandle(jobHandle);
    WriteFailureFrame(controlHandle, frame.runtimeEntryId, error);
    return 25;
  }

  ProcessIdentity identity{process.dwProcessId, 0};
  if (!GetStartTime(process.hProcess, &identity.startTime) || ResumeThread(process.hThread) ==
                                                               static_cast<DWORD>(-1)) {
    const DWORD error = GetLastError();
    TerminateJobObject(jobHandle, error);
    WaitForSingleObject(process.hProcess, kForcedTreeWaitMs);
    CloseHandle(process.hThread);
    CloseHandle(process.hProcess);
    CloseHandle(jobHandle);
    WriteFailureFrame(controlHandle, frame.runtimeEntryId, error);
    return 26;
  }
  CloseHandle(process.hThread);

  const bool identityWritten =
      WriteProcessIdentityFrame(controlHandle, frame.runtimeEntryId, identity);
  if (!identityWritten) {
    TerminateJobObject(jobHandle, ERROR_BROKEN_PIPE);
  }

  HANDLE mainClosedEvent = CreateEventW(nullptr, TRUE, FALSE, nullptr);
  ControlWatchContext watchContext{controlHandle, jobHandle, mainClosedEvent};
  HANDLE watchThread = mainClosedEvent == nullptr
                           ? nullptr
                           : CreateThread(nullptr, 0, WatchMainControl, &watchContext, 0, nullptr);
  if (!identityWritten || mainClosedEvent == nullptr || watchThread == nullptr) {
    const DWORD error = identityWritten ? GetLastError() : ERROR_BROKEN_PIPE;
    TerminateJobObject(jobHandle, error);
    WaitForSingleObject(process.hProcess, kForcedTreeWaitMs);
    if (watchThread != nullptr) {
      CancelSynchronousIo(watchThread);
      WaitForSingleObject(watchThread, INFINITE);
      CloseHandle(watchThread);
    }
    if (mainClosedEvent != nullptr) CloseHandle(mainClosedEvent);
    CloseHandle(process.hProcess);
    CloseHandle(jobHandle);
    WriteFailureFrame(controlHandle, frame.runtimeEntryId, error);
    return 27;
  }

  WaitForSingleObject(process.hProcess, INFINITE);
  DWORD exitCode = STILL_ACTIVE;
  if (!GetExitCodeProcess(process.hProcess, &exitCode)) exitCode = ERROR_PROCESS_ABORTED;

  bool empty = WaitForJobEmpty(jobHandle, kGracefulTreeWaitMs);
  if (!empty) {
    TerminateJobObject(jobHandle, ERROR_TIMEOUT);
    empty = WaitForJobEmpty(jobHandle, kForcedTreeWaitMs);
  }

  if (watchThread != nullptr) {
    CancelSynchronousIo(watchThread);
    WaitForSingleObject(watchThread, INFINITE);
    CloseHandle(watchThread);
  }
  if (mainClosedEvent != nullptr) CloseHandle(mainClosedEvent);
  CloseHandle(process.hProcess);

  if (empty) WriteConfirmedExitFrame(controlHandle, frame.runtimeEntryId, identity, exitCode);
  CloseHandle(jobHandle);
  return empty ? 0 : 28;
}

}  // namespace

int wmain() {
  HANDLE bootstrapHandle = GetStdHandle(STD_INPUT_HANDLE);
  if (bootstrapHandle == nullptr || bootstrapHandle == INVALID_HANDLE_VALUE) return 10;

  LaunchFrameV1 frame{};
  if (!ReadExact(bootstrapHandle, &frame, sizeof(frame))) return 11;
  if (!ValidateLaunchFrame(frame, bootstrapHandle)) return 12;
  return RunLaunch(frame, bootstrapHandle);
}
