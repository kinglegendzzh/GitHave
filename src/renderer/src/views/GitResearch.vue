<template>
  <v-container
    class="mt-4"
    style="display: block; width: 100%; max-width: 100%; padding: 0 16px"
  >
    <div v-cloak class="research-container">
      <!-- 初始加载状态 -->
      <div v-if="initialLoad && !files.length" class="text-center my-8">
        <img
          :src="placeholderImage"
          alt="Chart Placeholder"
          draggable="false"
          class="placeholder-image"
          style="max-width: 300px; opacity: 0.8"
        />
        <!--        <v-btn color="primary" class="mt-6 research-button" elevation="0" @click="selectDirectory">-->
        <!--          <v-icon left>mdi-folder-open</v-icon>-->
        <!--          初始化指定存储目录-->
        <!--        </v-btn>-->
      </div>

      <!-- 文件列表展示 -->
      <div v-else class="research-content">
        <div class="research-header">
          <h2>
            文件枢纽
            <span class="subtitle">各个智能体应用的洞见与分析文件都汇聚在这里...</span>
          </h2>
          <a-button class="refresh-button" @click="refreshAllReports">
            <template #icon><RefreshIcon /></template>
            刷新
          </a-button>
        </div>

        <!-- 文件类型标签页 -->
        <v-tabs v-model="activeTab" background-color="transparent" color="primary" class="mb-4">
          <v-tab value="codeReport">代码分析报告</v-tab>
          <v-tab value="commitAnalysis">提交记录分析报告</v-tab>
          <v-tab value="commitDetails">提交记录修改明细</v-tab>
          <v-tab value="contributionChart">仓库提交贡献榜</v-tab>
          <v-tab value="activityHeatmap">提交活跃度·热力图</v-tab>
          <v-tab value="weeklyReport">仓库报刊</v-tab>
        </v-tabs>

        <!-- 搜索和筛选工具栏 -->
        <v-row class="mb-4" align="center">
          <v-col cols="12" md="6">
            <v-text-field
              v-model="searchText"
              label="搜索文件名"
              prepend-inner-icon="mdi-magnify"
              variant="outlined"
              density="compact"
              clearable
              hide-details
            ></v-text-field>
          </v-col>
          <v-col cols="12" md="6">
            <v-select
              v-model="selectedFileTypes"
              :items="availableFileTypes"
              label="文件类型筛选"
              variant="outlined"
              density="compact"
              multiple
              chips
              clearable
              hide-details
            >
              <template #selection="{ item, index }">
                <v-chip
                  v-if="index < 2"
                  size="small"
                  :color="getFileTypeColor(item.value)"
                  text-color="white"
                >
                  {{ item.title }}
                </v-chip>
                <span v-if="index === 2" class="text-grey text-caption align-self-center">
                  (+{{ selectedFileTypes.length - 2 }} 其他)
                </span>
              </template>
            </v-select>
          </v-col>
        </v-row>

        <v-card class="content-card" variant="flat">
          <v-card-text class="content-container">
            <!-- 代码分析报告 -->
            <div v-if="activeTab === 'codeReport'">
              <div v-if="!filteredFiles.length" class="text-center py-4">
                <v-icon size="48" color="grey">mdi-file-document-outline</v-icon>
                <div class="text-body-1 mt-2">
                  {{
                    searchText || selectedFileTypes.length ? '未找到匹配的文件' : '暂无代码分析报告'
                  }}
                </div>
              </div>
              <recycle-scroller
                v-else
                :items="filteredFiles.slice(0, visibleCount)"
                :item-size="72"
                key-field="path"
                class="file-scroller"
              >
                <template #default="{ item: file }">
                  <v-list-item @click="previewFile(file)">
                    <template #prepend>
                      <v-icon :color="getFileIconColor(file.type)" size="large">
                        {{ getFileIcon(file.type) }}
                      </v-icon>
                    </template>
                    <v-list-item-title class="text-subtitle-1 font-weight-medium">
                      {{ file.name }}
                    </v-list-item-title>
                    <v-list-item-subtitle>
                      <span class="text-caption">{{ formatDate(file.modifiedTime) }}</span>
                      <v-chip
                        size="x-small"
                        class="ml-2"
                        :color="getFileTypeColor(file.type)"
                        text-color="white"
                      >
                        {{ file.type.toUpperCase() || 'UNKNOWN' }}
                      </v-chip>
                      <v-chip
                        v-for="(main_tag, tIndex) in file.main_tags"
                        :key="'tag-' + tIndex"
                        size="x-small"
                        class="ml-2"
                        color="green"
                        text-color="white"
                      >
                        {{ main_tag }}
                      </v-chip>
                      <v-chip
                        v-for="(tag, tIndex) in file.tags"
                        :key="'tag-' + tIndex"
                        size="x-small"
                        class="ml-2"
                        color="grey"
                        text-color="white"
                      >
                        {{ tag }}
                      </v-chip>
                    </v-list-item-subtitle>
                    <template #append>
                      <a-button type="text" size="small" @click.stop="openFile(file)">
                        <template #icon><OpenInNewIcon /></template>
                      </a-button>
                      <a-button type="text" size="small" @click.stop="showRenameDialog(file)">
                        <template #icon><EditIcon /></template>
                      </a-button>
                      <a-button type="text" size="small" danger @click.stop="removeFile(file)">
                        <template #icon><DeleteIcon /></template>
                      </a-button>
                    </template>
                  </v-list-item>
                </template>
              </recycle-scroller>
              <!-- 加载更多 -->
              <div v-if="filteredFiles.length > visibleCount" class="text-center py-4">
                <a-button type="primary" ghost class="load-more-button" @click="visibleCount += 40">
                  <template #icon><ArrowDownIcon /></template>
                  加载更多 ({{ filteredFiles.length - visibleCount }} 项)
                </a-button>
              </div>
            </div>
            <!-- 仓库提交贡献榜 -->
            <div v-else-if="activeTab === 'contributionChart'">
              <div v-if="filteredFiles.length === 0" class="text-center py-4">
                <v-icon size="48" color="grey">mdi-image-outline</v-icon>
                <div class="text-body-1 mt-2">
                  {{
                    searchText || selectedFileTypes.length ? '未找到匹配的文件' : '暂无贡献榜图片'
                  }}
                </div>
              </div>
              <v-list v-else lines="one">
                <v-list-item
                  v-for="file in filteredFiles"
                  :key="file.path"
                  @click="previewFile(file)"
                >
                  <template #prepend>
                    <v-icon color="orange" size="large">mdi-image-outline</v-icon>
                  </template>
                  <v-list-item-title class="text-subtitle-1 font-weight-medium">{{
                    file.name
                  }}</v-list-item-title>
                  <v-list-item-subtitle>
                    <span class="text-caption">{{ formatDate(file.modifiedTime) }}</span>
                    <v-chip size="x-small" class="ml-2" color="orange" text-color="white"
                      >IMG</v-chip
                    >
                    <v-chip
                      v-for="(main_tag, tIndex) in file.main_tags"
                      :key="'tag-' + tIndex"
                      size="x-small"
                      class="ml-2"
                      color="green"
                      text-color="white"
                    >
                      {{ main_tag }}
                    </v-chip>
                    <v-chip
                      v-for="(tag, tIndex) in file.tags"
                      :key="'tag-' + tIndex"
                      size="x-small"
                      class="ml-2"
                      color="grey"
                      text-color="white"
                    >
                      {{ tag }}
                    </v-chip>
                  </v-list-item-subtitle>
                  <template #append>
                    <a-button type="text" size="small" @click.stop="openFile(file)">
                      <template #icon><OpenInNewIcon /></template>
                    </a-button>
                    <a-button type="text" size="small" @click.stop="showRenameDialog(file)">
                      <template #icon><EditIcon /></template>
                    </a-button>
                    <a-button
                      type="text"
                      size="small"
                      danger
                      @click.stop="removeContributionChartFile(file)"
                    >
                      <template #icon><DeleteIcon /></template>
                    </a-button>
                  </template>
                </v-list-item>
              </v-list>
            </div>
            <!-- 仓库报刊 -->
            <div v-else-if="activeTab === 'weeklyReport'">
              <div v-if="filteredFiles.length === 0" class="text-center py-4">
                <v-icon size="48" color="grey">mdi-file-document-outline</v-icon>
                <div class="text-body-1 mt-2">
                  {{
                    searchText || selectedFileTypes.length ? '未找到匹配的文件' : '暂无仓库报刊文件'
                  }}
                </div>
              </div>
              <v-list v-else lines="two">
                <v-list-item
                  v-for="file in filteredFiles"
                  :key="file.path"
                  @click="previewFile(file)"
                >
                  <template #prepend>
                    <v-icon :color="getFileIconColor(file.type)" size="large">
                      {{ getFileIcon(file.type) }}
                    </v-icon>
                  </template>
                  <v-list-item-title class="text-subtitle-1 font-weight-medium">{{
                    file.name
                  }}</v-list-item-title>
                  <v-list-item-subtitle>
                    <span class="text-caption">{{ formatDate(file.modifiedTime) }}</span>
                    <v-chip
                      size="x-small"
                      class="ml-2"
                      :color="getFileTypeColor(file.type)"
                      text-color="white"
                    >
                      {{ file.type.toUpperCase() }}
                    </v-chip>
                    <v-chip
                      v-for="(main_tag, tIndex) in file.main_tags"
                      :key="'tag-' + tIndex"
                      size="x-small"
                      class="ml-2"
                      color="green"
                      text-color="white"
                    >
                      {{ main_tag }}
                    </v-chip>
                    <v-chip
                      v-for="(tag, tIndex) in file.tags"
                      :key="'tag-' + tIndex"
                      size="x-small"
                      class="ml-2"
                      color="grey"
                      text-color="white"
                    >
                      {{ tag }}
                    </v-chip>
                  </v-list-item-subtitle>
                  <template #append>
                    <a-button type="text" size="small" @click.stop="openFile(file)">
                      <template #icon><OpenInNewIcon /></template>
                    </a-button>
                    <a-button type="text" size="small" @click.stop="showRenameDialog(file)">
                      <template #icon><EditIcon /></template>
                    </a-button>
                    <a-button
                      type="text"
                      size="small"
                      danger
                      @click.stop="removeWeeklyReportFile(file)"
                    >
                      <template #icon><DeleteIcon /></template>
                    </a-button>
                  </template>
                </v-list-item>
              </v-list>
            </div>
            <div v-else-if="activeTab === 'activityHeatmap'">
              <div v-if="filteredFiles.length === 0" class="text-center py-4">
                <v-icon size="48" color="grey">mdi-image-outline</v-icon>
                <div class="text-body-1 mt-2">
                  {{
                    searchText || selectedFileTypes.length ? '未找到匹配的文件' : '暂无活跃度热力图'
                  }}
                </div>
              </div>
              <v-list v-else lines="one">
                <v-list-item
                  v-for="file in filteredFiles"
                  :key="file.path"
                  @click="previewFile(file)"
                >
                  <template #prepend>
                    <v-icon color="orange" size="large">mdi-image-outline</v-icon>
                  </template>
                  <v-list-item-title class="text-subtitle-1 font-weight-medium">{{
                    file.name
                  }}</v-list-item-title>
                  <v-list-item-subtitle>
                    <span class="text-caption">{{ formatDate(file.modifiedTime) }}</span>
                    <v-chip size="x-small" class="ml-2" color="orange" text-color="white"
                      >IMG</v-chip
                    >
                    <v-chip
                      v-for="(main_tag, tIndex) in file.main_tags"
                      :key="'tag-' + tIndex"
                      size="x-small"
                      class="ml-2"
                      color="green"
                      text-color="white"
                    >
                      {{ main_tag }}
                    </v-chip>
                    <v-chip
                      v-for="(tag, tIndex) in file.tags"
                      :key="'tag-' + tIndex"
                      size="x-small"
                      class="ml-2"
                      color="grey"
                      text-color="white"
                    >
                      {{ tag }}
                    </v-chip>
                  </v-list-item-subtitle>
                  <template #append>
                    <a-button type="text" size="small" @click.stop="openFile(file)">
                      <template #icon><OpenInNewIcon /></template>
                    </a-button>
                    <a-button type="text" size="small" @click.stop="showRenameDialog(file)">
                      <template #icon><EditIcon /></template>
                    </a-button>
                    <a-button
                      type="text"
                      size="small"
                      danger
                      @click.stop="removeActivityHeatmapFile(file)"
                    >
                      <template #icon><DeleteIcon /></template>
                    </a-button>
                  </template>
                </v-list-item>
              </v-list>
            </div>
            <div v-else-if="activeTab === 'commitDetails'">
              <div v-if="filteredFiles.length === 0" class="text-center py-4">
                <v-icon size="48" color="grey">mdi-file-delimited-outline</v-icon>
                <div class="text-body-1 mt-2">
                  {{
                    searchText || selectedFileTypes.length ? '未找到匹配的文件' : '暂无提交记录明细'
                  }}
                </div>
              </div>
              <v-list v-else lines="two">
                <v-list-item
                  v-for="file in filteredFiles"
                  :key="file.path"
                  @click="previewFile(file)"
                >
                  <template #prepend>
                    <v-icon color="green" size="large">mdi-file-delimited-outline</v-icon>
                  </template>
                  <v-list-item-title class="text-subtitle-1 font-weight-medium">{{
                    file.name
                  }}</v-list-item-title>
                  <v-list-item-subtitle>
                    <span class="text-caption">{{ formatDate(file.modifiedTime) }}</span>
                    <v-chip size="x-small" class="ml-2" color="green" text-color="white"
                      >CSV</v-chip
                    >
                    <v-chip
                      v-for="(main_tag, tIndex) in file.main_tags"
                      :key="'tag-' + tIndex"
                      size="x-small"
                      class="ml-2"
                      color="green"
                      text-color="white"
                    >
                      {{ main_tag }}
                    </v-chip>
                    <v-chip
                      v-for="(tag, tIndex) in file.tags"
                      :key="'tag-' + tIndex"
                      size="x-small"
                      class="ml-2"
                      color="grey"
                      text-color="white"
                    >
                      {{ tag }}
                    </v-chip>
                  </v-list-item-subtitle>
                  <template #append>
                    <a-button type="text" size="small" @click.stop="openFile(file)">
                      <template #icon><OpenInNewIcon /></template>
                    </a-button>
                    <a-button type="text" size="small" @click.stop="showRenameDialog(file)">
                      <template #icon><EditIcon /></template>
                    </a-button>
                    <a-button
                      type="text"
                      size="small"
                      danger
                      @click.stop="removeCommitDetailsFile(file)"
                    >
                      <template #icon><DeleteIcon /></template>
                    </a-button>
                  </template>
                </v-list-item>
              </v-list>
            </div>
            <div v-else-if="activeTab === 'commitAnalysis'">
              <div v-if="filteredFiles.length === 0" class="text-center py-4">
                <v-icon size="48" color="grey">mdi-file-document-outline</v-icon>
                <div class="text-body-1 mt-2">
                  {{
                    searchText || selectedFileTypes.length
                      ? '未找到匹配的文件'
                      : '暂无提交记录分析报告'
                  }}
                </div>
              </div>
              <v-list v-else lines="two">
                <v-list-item
                  v-for="file in filteredFiles"
                  :key="file.path"
                  @click="previewFile(file)"
                >
                  <template #prepend>
                    <v-icon :color="getFileIconColor(file.type)" size="large">
                      {{ getFileIcon(file.type) }}
                    </v-icon>
                  </template>
                  <v-list-item-title class="text-subtitle-1 font-weight-medium">{{
                    file.name
                  }}</v-list-item-title>
                  <v-list-item-subtitle>
                    <span class="text-caption">{{ formatDate(file.modifiedTime) }}</span>
                    <v-chip
                      size="x-small"
                      class="ml-2"
                      :color="getFileTypeColor(file.type)"
                      text-color="white"
                    >
                      {{ file.type.toUpperCase() }}
                    </v-chip>
                    <v-chip
                      v-for="(main_tag, tIndex) in file.main_tags"
                      :key="'tag-' + tIndex"
                      size="x-small"
                      class="ml-2"
                      color="green"
                      text-color="white"
                    >
                      {{ main_tag }}
                    </v-chip>
                    <v-chip
                      v-for="(tag, tIndex) in file.tags"
                      :key="'tag-' + tIndex"
                      size="x-small"
                      class="ml-2"
                      color="grey"
                      text-color="white"
                    >
                      {{ tag }}
                    </v-chip>
                  </v-list-item-subtitle>
                  <template #append>
                    <a-button type="text" size="small" @click.stop="openFile(file)">
                      <template #icon><OpenInNewIcon /></template>
                    </a-button>
                    <a-button type="text" size="small" @click.stop="showRenameDialog(file)">
                      <template #icon><EditIcon /></template>
                    </a-button>
                    <a-button
                      type="text"
                      size="small"
                      danger
                      @click.stop="removeCommitAnalysisFile(file)"
                    >
                      <template #icon><DeleteIcon /></template>
                    </a-button>
                  </template>
                </v-list-item>
              </v-list>
            </div>
          </v-card-text>
        </v-card>

        <!-- 文件预览对话框 -->
        <v-dialog v-model="previewDialog" max-width="98%">
          <v-card>
            <v-card-title class="d-flex align-center" style="overflow-x: auto">
              <span>{{ selectedFile?.name || '文件预览' }}</span>
              <v-spacer></v-spacer>
              <a-button type="text" @click="previewDialog = false">
                <template #icon><CloseIcon /></template>
              </a-button>
            </v-card-title>
            <v-divider></v-divider>
            <v-card-text class="preview-content">
              <div v-if="fileContent" class="pa-2">
                <div v-if="selectedFile.type === 'md'" class="markdown-container">
                  <!-- MD搜索工具栏 -->
                  <div class="md-search-bar">
                    <v-row align="center" class="mb-3">
                      <v-col cols="12" md="6">
                        <v-text-field
                          v-model="mdSearchText"
                          placeholder="搜索文档内容... (Enter: 下一个, Shift+Enter: 上一个)"
                          density="compact"
                          variant="outlined"
                          hide-details
                          clearable
                          @input="searchInMarkdown"
                          @keydown="handleSearchKeydown"
                        >
                          <template #prepend-inner>
                            <v-icon size="small">mdi-magnify</v-icon>
                          </template>
                          <template #append-inner>
                            <v-progress-circular
                              v-if="isSearching"
                              size="16"
                              width="2"
                              indeterminate
                              color="primary"
                              class="mr-2"
                            ></v-progress-circular>
                            <v-chip
                              v-if="isLargeFile"
                              size="x-small"
                              color="info"
                              variant="outlined"
                            >
                              全文搜索
                            </v-chip>
                          </template>
                        </v-text-field>
                      </v-col>
                      <v-col v-if="mdSearchText && mdSearchResults.length > 0" cols="12" md="6">
                        <div class="d-flex align-center">
                          <span class="text-caption mr-3">
                            {{ mdCurrentSearchIndex + 1 }} / {{ mdSearchResults.length }} 个结果
                            <span
                              v-if="isLargeFile && mdSearchResults.length > 0"
                              class="text-info"
                            >
                              (块 {{ mdSearchResults[mdCurrentSearchIndex]?.chunkIndex + 1 || 1 }})
                            </span>
                          </span>
                          <a-button
                            size="small"
                            :disabled="mdSearchResults.length === 0"
                            class="mr-2"
                            title="上一个结果 (Shift+Enter)"
                            @click="prevSearchResult"
                          >
                            <template #icon><ChevronUpIcon /></template>
                          </a-button>
                          <a-button
                            size="small"
                            :disabled="mdSearchResults.length === 0"
                            title="下一个结果 (Enter)"
                            @click="nextSearchResult"
                          >
                            <template #icon><ChevronDownIcon /></template>
                          </a-button>
                        </div>
                      </v-col>
                      <span v-if="mdSearchText && mdSearchResults.length === 0" cols="12">
                        <span class="text-caption text-grey">未找到匹配的内容</span>
                      </span>
                      <v-col v-if="isLargeFile && mdTotalChunks > 1" class="md-navigation">
                        <div class="md-info">
                          <v-chip size="small" color="info" variant="outlined">
                            <v-icon left size="small">mdi-file-document</v-icon>
                            大文件模式 ({{ Math.round(fileContent.length / 1024) }}KB)
                          </v-chip>
                          <v-chip size="small" color="primary" variant="outlined" class="ml-2">
                            第 {{ mdCurrentChunk + 1 }} / {{ mdTotalChunks }} 块
                          </v-chip>
                        </div>
                        <div class="md-controls mt-2 mb-2">
                          <a-button
                            type="info"
                            size="small"
                            :disabled="mdCurrentChunk === 0"
                            @click="mdCurrentChunk--"
                          >
                            <template #icon><ChevronLeftIcon /></template>
                            上一块
                          </a-button>
                          <a-button
                            type="info"
                            size="small"
                            class="ml-2"
                            :disabled="mdCurrentChunk >= mdTotalChunks - 1"
                            @click="mdCurrentChunk++"
                          >
                            下一块
                            <template #icon><ChevronRightIcon /></template>
                          </a-button>
                        </div>
                      </v-col>
                    </v-row>
                  </div>

                  <!-- MD内容显示 -->
                  <div class="markdown-preview" v-html="displayedMarkdown"></div>

                  <!-- 加载状态 -->
                  <div v-if="mdLoading" class="text-center py-4">
                    <v-progress-circular
                      indeterminate
                      color="primary"
                      size="24"
                    ></v-progress-circular>
                    <div class="text-caption mt-2">加载中...</div>
                  </div>
                </div>
                <div v-if="selectedFile?.type === 'csv'" class="csv-container">
                  <!-- CSV信息栏 -->
                  <div class="csv-info-bar">
                    <div class="csv-stats">
                      <v-chip size="small" color="primary" variant="outlined">
                        <v-icon left size="small">mdi-table</v-icon>
                        {{ csvHeaders.length }} 列
                      </v-chip>
                      <v-chip size="small" color="success" variant="outlined" class="ml-2">
                        <v-icon left size="small">mdi-format-list-numbered</v-icon>
                        {{ csvData.length }} 行
                      </v-chip>
                      <v-chip
                        v-if="isLargeFile"
                        size="small"
                        color="warning"
                        variant="outlined"
                        class="ml-2"
                      >
                        <v-icon left size="small">mdi-flash</v-icon>
                        大文件模式
                      </v-chip>
                    </div>
                    <div class="csv-search">
                      <v-text-field
                        v-model="csvSearchText"
                        placeholder="搜索内容..."
                        density="compact"
                        variant="outlined"
                        hide-details
                        clearable
                        style="min-width: 500px"
                      >
                        <template #prepend-inner>
                          <v-icon size="small">mdi-magnify</v-icon>
                        </template>
                      </v-text-field>
                    </div>
                  </div>

                  <!-- CSV分页控制 -->
                  <div
                    v-if="isLargeFile && csvTotalPages > 1 && !csvSearchText"
                    class="csv-pagination"
                  >
                    <div class="pagination-info">
                      <span class="text-caption">
                        第 {{ (csvCurrentPage - 1) * csvPageSize + 1 }} -
                        {{ Math.min(csvCurrentPage * csvPageSize, csvData.length) }} 行， 共
                        {{ csvData.length }} 行
                      </span>
                    </div>
                    <div class="pagination-controls">
                      <a-button
                        type="info"
                        size="small"
                        :disabled="csvCurrentPage === 1"
                        @click="csvCurrentPage--"
                      >
                        <template #icon><ChevronLeftIcon /></template>
                        上一页
                      </a-button>
                      <span class="mx-3 text-caption">
                        {{ csvCurrentPage }} / {{ csvTotalPages }}
                      </span>
                      <a-button
                        type="info"
                        size="small"
                        :disabled="csvCurrentPage >= csvTotalPages"
                        @click="csvCurrentPage++"
                      >
                        下一页
                        <template #icon><ChevronRightIcon /></template>
                      </a-button>
                    </div>
                  </div>

                  <!-- CSV表格 -->
                  <div class="csv-preview">
                    <!-- 加载状态 -->
                    <div v-if="csvLoading" class="text-center py-4">
                      <v-progress-circular
                        indeterminate
                        color="primary"
                        size="24"
                      ></v-progress-circular>
                      <div class="text-caption mt-2">加载中...</div>
                    </div>

                    <!-- 表格内容 -->
                    <div v-else-if="csvHeaders.length > 0" class="csv-table-container">
                      <table class="csv-table">
                        <thead>
                          <tr>
                            <th class="row-number-header">#</th>
                            <th v-for="(header, index) in csvHeaders" :key="index">{{ header }}</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr v-for="(row, rowIndex) in filteredCsvData" :key="rowIndex">
                            <td class="row-number">{{ getOriginalRowIndex(rowIndex) + 1 }}</td>
                            <td v-for="(cell, cellIndex) in row" :key="cellIndex" :title="cell">
                              <span v-html="highlightSearchText(cell)"></span>
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>

                    <!-- 无结果提示 -->
                    <div v-if="filteredCsvData.length === 0 && csvSearchText" class="no-results">
                      <v-icon color="grey">mdi-magnify</v-icon>
                      <div class="text-body-2 mt-2">未找到匹配的内容</div>
                    </div>

                    <!-- 空数据提示 -->
                    <div v-if="csvHeaders.length === 0 && !csvLoading" class="no-results">
                      <v-icon color="grey">mdi-table</v-icon>
                      <div class="text-body-2 mt-2">无法解析CSV数据</div>
                    </div>
                  </div>
                </div>
                <div
                  v-else-if="['png', 'jpg', 'jpeg'].includes(selectedFile?.type)"
                  class="image-container"
                >
                  <div
                    v-if="fileContent && !fileContent.startsWith('无法预览')"
                    class="image-preview"
                  >
                    <img
                      :src="fileContent"
                      :alt="selectedFile.name"
                      style="
                        max-width: 100%;
                        max-height: 80vh;
                        object-fit: contain;
                        display: block;
                        margin: 0 auto;
                      "
                      @error="handleImageError"
                      @load="handleImageLoad"
                    />
                    <div class="image-info mt-2 text-center">
                      <v-chip size="small" color="info" variant="outlined">
                        <v-icon left size="small">mdi-image</v-icon>
                        {{ selectedFile.name }}
                      </v-chip>
                    </div>
                  </div>
                  <div v-else class="text-center py-4">
                    <v-icon size="48" color="error">mdi-image-broken</v-icon>
                    <div class="text-body-1 mt-2 text-error">{{ fileContent }}</div>
                    <a-button type="primary" ghost class="mt-2" @click="openFile(selectedFile)">
                      在外部打开
                    </a-button>
                  </div>
                </div>
                <div v-else-if="selectedFile?.type === 'docx'">
                  {{ fileContent }}
                </div>
              </div>
              <div v-else class="d-flex justify-center align-center" style="height: 200px">
                <v-progress-circular indeterminate color="primary"></v-progress-circular>
              </div>
            </v-card-text>
            <v-card-actions>
              <v-spacer></v-spacer>
              <a-button type="primary" ghost @click="openFile(selectedFile)">
                在外部打开
                <template #icon><OpenInNewIcon /></template>
              </a-button>
            </v-card-actions>
          </v-card>
        </v-dialog>

        <!-- 重命名对话框 -->
        <v-dialog v-model="renameDialog" max-width="500px">
          <v-card>
            <v-card-title class="d-flex align-center">
              <v-icon left>mdi-pencil</v-icon>
              <span>重命名文件</span>
              <v-spacer></v-spacer>
              <a-button type="text" @click="renameDialog = false">
                <template #icon><CloseIcon /></template>
              </a-button>
            </v-card-title>
            <v-divider></v-divider>
            <v-card-text>
              <div class="mb-4">
                <div class="text-body-2 text-grey-darken-1 mb-2">当前文件名：</div>
                <div class="text-body-1">{{ renameFile?.name }}</div>
              </div>
              <v-text-field
                v-model="newFileName"
                label="新文件名"
                variant="outlined"
                density="comfortable"
                hide-details="auto"
                :rules="[(v) => !!v || '文件名不能为空']"
                @keyup.enter="handleRename"
              ></v-text-field>
            </v-card-text>
            <v-card-actions>
              <v-spacer></v-spacer>
              <a-button @click="renameDialog = false"> 取消 </a-button>
              <a-button type="primary" ghost :disabled="!newFileName" @click="handleRename">
                确认重命名
              </a-button>
            </v-card-actions>
          </v-card>
        </v-dialog>
      </div>
    </div>
  </v-container>
</template>

<script>
import { RecycleScroller } from 'vue-virtual-scroller'
import 'vue-virtual-scroller/dist/vue-virtual-scroller.css'
import SVG from '../assets/report.svg'
import {
  deepResearchFiles,
  deleteFile,
  commitsResearchFiles,
  commitsDetailsFileList,
  renameFile,
  heatmapFiles,
  contributionChartFiles,
  weeklyReportFilesList
} from '../service/api'
import MarkdownIt from 'markdown-it'
// import path from 'path-browserify'; // 移除未使用的 path
// import store from '../store'; // 移除未使用的 store
import { mapState } from 'vuex'
import hljs from 'highlight.js'
import 'highlight.js/styles/docco.css'
// Ant Design Icons
import {
  ReloadOutlined as RefreshIcon,
  ExportOutlined as OpenInNewIcon,
  EditOutlined as EditIcon,
  DeleteOutlined as DeleteIcon,
  DownOutlined as ArrowDownIcon,
  CloseOutlined as CloseIcon,
  UpOutlined as ChevronUpIcon,
  DownOutlined as ChevronDownIcon,
  LeftOutlined as ChevronLeftIcon,
  RightOutlined as ChevronRightIcon
} from '@ant-design/icons-vue'

export default {
  name: 'GitResearch',
  components: {
    RecycleScroller,
    RefreshIcon,
    OpenInNewIcon,
    EditIcon,
    DeleteIcon,
    ArrowDownIcon,
    CloseIcon,
    ChevronUpIcon,
    ChevronDownIcon,
    ChevronLeftIcon,
    ChevronRightIcon
  },
  data() {
    return {
      visibleCount: 32,
      initialLoad: true, // 初次加载标识
      placeholderImage: SVG, // 外部矢量图路径
      selectedDirectory: '', // 选中的目录路径
      files: [], // 所有文件列表
      commitAnalysisFiles: [], // 提交记录分析报告文件列表
      commitDetailFiles: [], // 提交记录明细文件列表
      activityHeatmapFiles: [], // 热力图文件列表
      contributionChartFiles: [], // 贡献图表文件列表
      weeklyReportFiles: [], // 仓库报刊文件列表
      activeTab: 'codeReport', // 当前活动的标签页
      previewDialog: false, // 预览对话框显示状态
      selectedFile: null, // 当前选中的文件
      fileContent: null, // 文件内容
      csvHeaders: [], // CSV文件表头
      csvData: [], // CSV文件数据
      csvSearchText: '', // CSV搜索文本
      csvFilteredIndexes: [], // 过滤后的行索引
      renameDialog: false, // 重命名对话框显示状态
      renameFile: null, // 当前要重命名的文件
      newFileName: '', // 新文件名
      searchText: '', // 文件名搜索文本
      selectedFileTypes: [], // 选中的文件类型
      // 性能优化相关
      csvPageSize: 100, // CSV分页大小
      csvCurrentPage: 1, // CSV当前页
      csvTotalRows: 0, // CSV总行数
      csvLoading: false, // CSV加载状态
      // 定时刷新相关
      refreshTimer: null, // 定时器引用
      mdChunkSize: 80000, // MD文件分块大小（字符数）
      mdCurrentChunk: 0, // MD当前显示的块
      mdTotalChunks: 0, // MD总块数
      mdLoading: false, // MD加载状态
      mdSearchText: '', // MD文件搜索文本
      mdSearchResults: [], // MD搜索结果
      mdCurrentSearchIndex: 0, // 当前搜索结果索引
      isSearching: false, // 是否正在搜索中
      searchTask: null, // 搜索任务的timeout引用
      isLargeFile: false, // 是否为大文件
      md: new MarkdownIt({
        linkify: true,
        highlight: (str, lang) => {
          const validLang = hljs.getLanguage(lang) ? lang : 'plaintext'
          return hljs.highlight(str, { language: validLang }).value
        }
      }).use(function (md) {
        // 自定义链接渲染器，使所有链接在新窗口中打开
        const defaultRender =
          md.renderer.rules.link_open ||
          function (tokens, idx, options, env, renderer) {
            return renderer.renderToken(tokens, idx, options)
          }

        md.renderer.rules.link_open = function (tokens, idx, options, env, renderer) {
          const token = tokens[idx]
          const hrefIndex = token.attrIndex('href')

          if (hrefIndex >= 0) {
            // 添加 target="_blank" 和 rel="noopener noreferrer" 属性
            token.attrPush(['target', '_blank'])
            token.attrPush(['rel', 'noopener noreferrer'])
          }

          return defaultRender(tokens, idx, options, env, renderer)
        }

        // 自定义图片渲染器，处理本地图片路径
        const defaultImageRender =
          md.renderer.rules.image ||
          function (tokens, idx, options, env, renderer) {
            return renderer.renderToken(tokens, idx, options)
          }

        md.renderer.rules.image = function (tokens, idx, options, env, renderer) {
          const token = tokens[idx]
          const srcIndex = token.attrIndex('src')

          if (srcIndex >= 0) {
            const src = token.attrs[srcIndex][1]

            // 检查是否为本地路径（不是http/https/data协议）
            if (
              src &&
              !src.startsWith('http') &&
              !src.startsWith('data:') &&
              !src.startsWith('//')
            ) {
              // 将本地路径标记为需要异步加载
              token.attrs[srcIndex][1] = `local-image://${src}`
              token.attrPush(['data-original-src', src])
              token.attrPush(['class', 'local-image-placeholder'])
              token.attrPush(['alt', token.content || '本地图片'])
            }
          }

          return defaultImageRender(tokens, idx, options, env, renderer)
        }
      }),
      renderedMarkdown: '',
      customAppMapping: {
        '.txt': { win32: 'notepad', linux: 'gedit' },
        '.java': { darwin: 'code', win32: 'code', linux: 'code' },
        '.js': { darwin: 'code', win32: 'code', linux: 'code' },
        '.vue': { darwin: 'code', win32: 'code', linux: 'code' },
        '.go': { darwin: 'code', win32: 'code', linux: 'code' },
        '.sh': { darwin: 'code', win32: 'notepad', linux: 'gedit' },
        '.md': { darwin: 'code', win32: 'notepad', linux: 'gedit' }, // todo Windows打开md文件报错修复一下
        '.markdown': { darwin: 'code', win32: 'notepad', linux: 'gedit' },
        '.yml': { darwin: 'code', win32: 'code', linux: 'code' },
        '.yaml': { darwin: 'code', win32: 'code', linux: 'code' },
        '.json': { darwin: 'code', win32: 'notepad', linux: 'gedit' },
        '.xml': { darwin: 'code', win32: 'notepad', linux: 'gedit' },
        '.html': { darwin: 'code', win32: 'notepad', linux: 'gedit' },
        '.css': { darwin: 'code', win32: 'notepad', linux: 'gedit' }
      },
      fileTypeMapping: {
        csv: 'csv表格（在线预览）',
        xlsx: 'Excel表格',
        xls: 'Excel表格',
        md: 'Markdown文档（在线预览）',
        docx: 'Word文档',
        doc: 'Word文档',
        png: 'PNG图片（在线预览）',
        jpg: 'JPG图片（在线预览）',
        jpeg: 'JPEG图片（在线预览）'
      },

      // ─────────────────────────────────────────
      // spec-003 新增状态字段
      // 与原 activeTab + previewDialog 模型并存，T16 接通后逐步替换
      // ─────────────────────────────────────────
      // Reader tab 系统
      openTabs: [], // ReaderTab[]: { id, file, isPreview, readerState }
      activeTabId: null, // 当前 active tab id
      // 左栏 sidebar 状态
      sidebarSearchQuery: '',
      expandedCategories: ['codeReport'], // 默认展开第一组
      // 全屏 / TOC 状态
      isFullscreen: false,
      tocOpen: false,
      currentToc: [], // 当前 reader 抽出的 toc 树
      activeTocId: null // scroll-spy 高亮章节
    }
  },
  computed: {
    ...mapState({
      snackbar: (state) => state.snackbar
    }),
    // 代码分析报告（docx/md）
    codeReportFiles() {
      return this.files.filter((f) => f.category === 'codeReport')
    },

    // 可用的文件类型列表
    availableFileTypes() {
      // 根据当前标签页获取对应的文件列表
      let currentFiles = this.files

      if (this.activeTab === 'codeReport') {
        currentFiles = this.codeReportFiles
      } else if (this.activeTab === 'commitAnalysis') {
        currentFiles = this.commitAnalysisFiles
      } else if (this.activeTab === 'commitDetails') {
        currentFiles = this.commitDetailFiles
      } else if (this.activeTab === 'contributionChart') {
        currentFiles = this.contributionChartFiles
      } else if (this.activeTab === 'activityHeatmap') {
        currentFiles = this.activityHeatmapFiles
      } else if (this.activeTab === 'weeklyReport') {
        currentFiles = this.weeklyReportFiles
      }

      // 从当前tab页的文件列表中提取所有不同的文件类型
      const types = [...new Set(currentFiles.map((file) => file.type))]
        .filter((type) => type) // 过滤掉空值
        .sort() // 按字母顺序排序

      // 转换为select组件需要的格式，如果fileTypeMapping中没有对应的映射，则使用原始类型名
      return types.map((type) => ({
        title: this.fileTypeMapping[type] || type.toUpperCase(),
        value: type
      }))
    },

    // 根据搜索文本和选中的文件类型筛选文件
    filteredFiles() {
      let result = this.files

      // 根据当前标签页筛选文件类别
      if (this.activeTab === 'codeReport') {
        result = this.codeReportFiles
      } else if (this.activeTab === 'commitAnalysis') {
        result = this.commitAnalysisFiles
      } else if (this.activeTab === 'commitDetails') {
        result = this.commitDetailFiles
      } else if (this.activeTab === 'contributionChart') {
        result = this.contributionChartFiles
      } else if (this.activeTab === 'activityHeatmap') {
        result = this.activityHeatmapFiles
      } else if (this.activeTab === 'weeklyReport') {
        result = this.weeklyReportFiles
      }

      // 根据搜索文本筛选
      if (this.searchText) {
        const searchLower = this.searchText.toLowerCase()
        result = result.filter((file) => file.name.toLowerCase().includes(searchLower))
      }

      // 根据选中的文件类型筛选
      if (this.selectedFileTypes.length > 0) {
        result = result.filter((file) => this.selectedFileTypes.includes(file.type))
      }

      return result
    },

    // 过滤后的CSV数据（分页优化）
    filteredCsvData() {
      if (!this.csvSearchText || !this.csvData.length) {
        // this.csvFilteredIndexes = this.csvData.map((_, index) => index); // 移除副作用
        // 对于大文件，只返回当前页的数据
        if (this.isLargeFile && this.csvData.length > this.csvPageSize) {
          const startIndex = (this.csvCurrentPage - 1) * this.csvPageSize
          const endIndex = Math.min(startIndex + this.csvPageSize, this.csvData.length)
          return this.csvData.slice(startIndex, endIndex)
        }
        return this.csvData
      }

      const searchText = this.csvSearchText.toLowerCase()
      const filtered = []
      const indexes = []

      this.csvData.forEach((row, index) => {
        const rowText = row.join(' ').toLowerCase()
        if (rowText.includes(searchText)) {
          filtered.push(row)
          indexes.push(index)
        }
      })
      // 使用方法更新，避免直接修改
      this.setCsvFilteredIndexes(indexes)
      return filtered
    },

    // CSV总页数
    csvTotalPages() {
      if (!this.isLargeFile) return 1
      return Math.ceil(this.csvData.length / this.csvPageSize)
    },

    // 当前显示的MD内容
    displayedMarkdown() {
      let content = ''

      if (!this.isLargeFile || !this.fileContent) {
        content = this.renderedMarkdown
      } else {
        // 对于大文件，只显示当前块的内容
        const startIndex = this.mdCurrentChunk * this.mdChunkSize
        const endIndex = Math.min(startIndex + this.mdChunkSize, this.fileContent.length)
        const chunk = this.fileContent.slice(startIndex, endIndex)
        content = this.md.render(chunk)
      }

      // 如果有搜索文本，添加高亮
      if (this.mdSearchText && content) {
        content = this.highlightMarkdownSearchText(content)
      }

      return content
    },

    // ─────────────────────────────────────────
    // spec-003 新增 computed
    // ─────────────────────────────────────────
    /** 6 类文件分组（按 category 派生），用于 FpSidebar accordion */
    categorizedFiles() {
      return {
        codeReport: this.codeReportFiles,
        commitAnalysis: this.commitAnalysisFiles,
        commitDetails: this.commitDetailFiles,
        contributionChart: this.contributionChartFiles,
        activityHeatmap: this.activityHeatmapFiles,
        weeklyReport: this.weeklyReportFiles
      }
    },

    /** 当前 active reader tab 对象 */
    activeReaderTab() {
      if (!this.activeTabId) return null
      return this.openTabs.find((t) => t.id === this.activeTabId) || null
    }
  },
  watch: {
    // 监听标签页变化，重置搜索和筛选条件
    activeTab() {
      this.resetFilters()
      this.visibleCount = 10 // 重置可见数量
    },

    // 监听displayedMarkdown变化，处理本地图片
    displayedMarkdown() {
      if (this.selectedFile && this.selectedFile.type === 'md') {
        this.$nextTick(() => {
          this.processLocalImages(this.selectedFile.path)
        })
      }
    },

    // 监听MD搜索文本变化
    mdSearchText() {
      this.searchInMarkdown()
    }
  },
  created() {
    // this.loadMockData()
    this.fetchCodeReports()
    this.fetchCommitAnalysisReports()
    this.fetchCommitDetailsFiles()
    this.fetchContributionChartFiles()
    this.fetchHeatmapFiles()
    this.fetchWeeklyReportFiles() // 新增：获取仓库报刊文件列表
  },
  mounted() {
    // 监听路由变化，管理定时器
    this.$watch(
      '$route.path',
      (newPath, oldPath) => {
        console.log('GitResearch 路由变化:', oldPath, '->', newPath)

        // 如果切换到文件枢纽页面，启动定时器
        if (newPath === '/report' || newPath.includes('/report')) {
          console.log('切换到文件枢纽页面，启动定时器')
          this.startRefreshTimer()
        } else {
          // 如果离开文件枢纽页面，停止定时器
          console.log('离开文件枢纽页面，停止定时器')
          this.clearRefreshTimer()
        }
      },
      { immediate: true }
    )

    // spec-003：全局快捷键（Cmd/Ctrl+\ 全屏；Esc 退出）
    document.addEventListener('keydown', this.fpHandleKeydown)
  },
  beforeUnmount() {
    // 清理所有定时器，防止内存泄漏
    try {
      if (this && typeof this.clearAllTimers === 'function') {
        this.clearAllTimers()
      }
    } catch (error) {
      console.error('组件卸载时清理定时器失败:', error)
    }

    // spec-003：移除快捷键监听
    document.removeEventListener('keydown', this.fpHandleKeydown)
  },
  beforeRouteEnter(to, from, next) {
    // 路由进入时的处理
    next(() => {
      console.log('GitResearch 路由进入，开启定时任务')
      // 定时器由路由监听器管理，这里不需要手动启动
      // 如果当前就在文件枢纽页面，路由监听器会自动启动定时器
    })
  },
  beforeRouteLeave(to, from, next) {
    // 只有在真正离开文件枢纽页面时才停止定时器
    if (to.path !== '/report' && !to.path.includes('/report')) {
      console.log('GitResearch 路由离开，清除定时任务')
      // 添加安全检查，确保组件实例存在
      if (this && typeof this.clearAllTimers === 'function') {
        this.clearAllTimers()
      }
    }
    next()
  },
  methods: {
    // 重置搜索和筛选条件
    resetFilters() {
      this.selectedFileTypes = []
    },

    async removeFile(file) {
      //二次确认
      if (confirm('确定要删除吗？')) {
        if (file.raw.id === undefined || file.raw.id === null) {
          try {
            window.electron.deleteFile(file.raw.path)
          } catch (error) {
            console.error('删除示例文件失败:', error)
            this.$store.dispatch('snackbar/showSnackbar', {
              message: '删除示例文件失败',
              type: 'error'
            })
          }
          return
        }
        try {
          await deleteFile(file.raw.id) // 移除未使用的 res
          this.files = this.files.filter((f) => f.raw.id !== file.raw.id)
          this.fetchCodeReports()
          this.$store.dispatch('snackbar/showSnackbar', {
            message: '删除成功',
            type: 'success'
          })
        } catch (error) {
          console.error('删除文件失败:', error)
          this.$store.dispatch('snackbar/showSnackbar', {
            message: '删除失败',
            type: 'error'
          })
        }
      }
    },
    async removeCommitAnalysisFile(file) {
      //二次确认
      if (confirm('确定要删除吗？')) {
        try {
          await deleteFile(file.raw.id) // 移除未使用的 res
          this.commitAnalysisFiles = this.commitAnalysisFiles.filter(
            (f) => f.raw.id !== file.raw.id
          )
          this.fetchCommitAnalysisReports()
          this.$store.dispatch('snackbar/showSnackbar', {
            message: '删除成功',
            type: 'success'
          })
        } catch (error) {
          console.error('删除文件失败:', error)
          this.$store.dispatch('snackbar/showSnackbar', {
            message: '删除失败',
            type: 'error'
          })
        }
      }
    },
    async removeActivityHeatmapFile(file) {
      //二次确认
      if (confirm('确定要删除吗？')) {
        try {
          await deleteFile(file.raw.id) // 移除未使用的 res
          this.activityHeatmapFiles = this.activityHeatmapFiles.filter(
            (f) => f.raw.id !== file.raw.id
          )
          this.fetchHeatmapFiles()
          this.$store.dispatch('snackbar/showSnackbar', {
            message: '删除成功',
            type: 'success'
          })
        } catch (error) {
          console.error('删除文件失败:', error)
          this.$store.dispatch('snackbar/showSnackbar', {
            message: '删除失败',
            type: 'error'
          })
        }
      }
    },
    async removeContributionChartFile(file) {
      //二次确认
      if (confirm('确定要删除吗？')) {
        try {
          await deleteFile(file.raw.id) // 移除未使用的 res
          this.contributionChartFiles = this.contributionChartFiles.filter(
            (f) => f.raw.id !== file.raw.id
          )
          this.fetchContributionChartFiles()
          this.$store.dispatch('snackbar/showSnackbar', {
            message: '删除成功',
            type: 'success'
          })
        } catch (error) {
          console.error('删除文件失败:', error)
          this.$store.dispatch('snackbar/showSnackbar', {
            message: '删除失败',
            type: 'error'
          })
        }
      }
    },
    async removeWeeklyReportFile(file) {
      //二次确认
      if (confirm('确定要删除吗？')) {
        try {
          await deleteFile(file.raw.id)
          this.weeklyReportFiles = this.weeklyReportFiles.filter((f) => f.raw.id !== file.raw.id)
          // 重新获取列表，或者直接从当前列表移除
          // this.fetchWeeklyReportFiles(); // 如果需要实时更新
          this.$store.dispatch('snackbar/showSnackbar', {
            message: '删除成功',
            type: 'success'
          })
        } catch (error) {
          console.error('删除仓库报刊文件失败:', error)
          this.$store.dispatch('snackbar/showSnackbar', {
            message: '删除失败',
            type: 'error'
          })
        }
      }
    },
    async removeCommitDetailsFile(file) {
      //二次确认
      if (confirm('确定要删除吗？')) {
        try {
          await deleteFile(file.raw.id) // 移除未使用的 res
          // 从commitDetailFiles中移除
          this.commitDetailFiles = this.commitDetailFiles.filter((f) => f.raw.id !== file.raw.id)
          // 从总文件列表中移除
          this.files = this.files.filter((f) => f.raw?.id !== file.raw.id)
          this.$store.dispatch('snackbar/showSnackbar', {
            message: '删除成功',
            type: 'success'
          })
        } catch (error) {
          console.error('删除文件失败:', error)
          this.$store.dispatch('snackbar/showSnackbar', {
            message: '删除失败',
            type: 'error'
          })
        }
      }
    },
    // 新增：获取仓库报刊文件列表
    async fetchWeeklyReportFiles() {
      try {
        const res = await weeklyReportFilesList()
        // 假设 res.data 就是文件数组
        let apiFiles = res.data.map((item) => {
          const extMatch = item.file_path.match(/\.([a-zA-Z0-9]+)$/)
          const ext = extMatch ? extMatch[1] : (item.file_type || '').toLowerCase()
          const tags = ext === 'md' ? ['可预览'] : []
          return {
            name: item.file_name,
            path: item.file_path,
            type: ext,
            modifiedTime: new Date(item.updated_at.Time),
            main_tags: ['代码报刊'],
            tags,
            raw: item,
            category: 'weeklyReport'
          }
        })
        // 过滤掉状态不为success的文件
        apiFiles = apiFiles.filter((item) => item.raw.status === 'success')
        // 将仓库报刊文件添加到总文件列表中
        this.files = this.files.filter((f) => f.category !== 'weeklyReport').concat(apiFiles)
        this.weeklyReportFiles = apiFiles
      } catch (error) {
        console.error('获取仓库报刊文件列表失败:', error)
        // 可选：显示错误提示
        this.$store.dispatch('snackbar/showSnackbar', {
          message: '获取仓库报刊文件列表失败',
          type: 'error'
        })
      }
    },
    // 显示重命名对话框
    showRenameDialog(file) {
      this.renameFile = file
      this.newFileName = file.name
      this.renameDialog = true
    },
    // 处理重命名
    async handleRename() {
      if (!this.newFileName || !this.renameFile) {
        return
      }

      try {
        await renameFile(this.renameFile.raw.id, this.newFileName)

        // 更新本地数据
        const updateFileName = (fileList) => {
          const fileIndex = fileList.findIndex((f) => f.raw.id === this.renameFile.raw.id)
          if (fileIndex !== -1) {
            fileList[fileIndex].name = this.newFileName
          }
        }

        // 更新各个文件列表中的文件名
        updateFileName(this.files)
        updateFileName(this.commitAnalysisFiles)
        updateFileName(this.commitDetailFiles)
        updateFileName(this.activityHeatmapFiles)
        updateFileName(this.contributionChartFiles)
        updateFileName(this.weeklyReportFiles)

        this.fetchCodeReports()
        this.fetchCommitAnalysisReports()
        this.fetchCommitDetailsFiles()
        this.fetchContributionChartFiles()
        this.fetchHeatmapFiles()
        this.fetchWeeklyReportFiles()

        this.$store.dispatch('snackbar/showSnackbar', {
          message: '重命名成功',
          type: 'success'
        })

        this.renameDialog = false
        this.renameFile = null
        this.newFileName = ''
      } catch (error) {
        console.error('重命名文件失败:', error)
        this.$store.dispatch('snackbar/showSnackbar', {
          message: '重命名失败',
          type: 'error'
        })
      }
    },
    async getAppPath(appName) {
      try {
        const appPath = await window.electron.getAppPathIPC(appName)
        if (!appPath) throw new Error(`获取的应用路径为空: ${appName}`)
        return appPath
      } catch (err) {
        console.error('获取应用路径失败:', err)
        return null
      }
    },
    async fetchCodeReports() {
      try {
        // 1. 先拿到静态示例文件列表
        const examples = await window.electron.getStaticFileList('static', 'deep_research')

        // 2. 再调用后端接口拿到实际报告
        const res = await deepResearchFiles()
        // 假设 res.data 就是文件数组
        let apiFiles = res.data.map((item) => {
          const extMatch = item.file_path.match(/\.([a-zA-Z0-9]+)$/)
          const ext = extMatch ? extMatch[1] : (item.file_type || '').toLowerCase()
          const tags = ext === 'md' ? ['可预览'] : []
          return {
            name: item.file_name,
            path: item.file_path,
            type: ext,
            modifiedTime: new Date(item.updated_at.Time),
            main_tags: ['来源于空间透镜'],
            tags,
            raw: item,
            category: 'codeReport'
          }
        })
        // 过滤掉状态不为success的文件
        apiFiles = apiFiles.filter((item) => item.raw.status === 'success')

        // 3. 把静态示例文件也映射成同样的结构
        const exampleFiles = examples.map((file) => {
          const extMatch = file.name.match(/\.([a-zA-Z0-9]+)$/)
          const ext = extMatch ? extMatch[1] : ''
          const tags = ext === 'md' ? ['可预览'] : []
          return {
            name: file.name,
            path: file.path,
            type: ext,
            modifiedTime: new Date(file.creationDate),
            main_tags: ['示例文件'], // 可以改成你需要的标签
            tags,
            raw: file,
            category: 'codeReport'
          }
        })

        // 4. 合并两部分到 this.files
        // 先过滤掉已有的代码分析报告文件，再添加新的
        this.files = this.files
          .filter((f) => f.category !== 'codeReport')
          .concat([...apiFiles, ...exampleFiles])
      } catch (error) {
        console.error('获取代码分析报告失败：', error)
      }
    },
    async fetchCommitAnalysisReports() {
      try {
        const res = await commitsResearchFiles()
        // 假设 res.data 就是文件数组
        let apiFiles = res.data.map((item) => {
          const extMatch = item.file_path.match(/\.([a-zA-Z0-9]+)$/)
          const ext = extMatch ? extMatch[1] : (item.file_type || '').toLowerCase()
          const tags = ext === 'md' ? ['可预览'] : []
          return {
            name: item.file_name,
            path: item.file_path,
            type: ext,
            modifiedTime: new Date(item.updated_at.Time),
            main_tags: ['提交记录分析'],
            tags,
            raw: item,
            category: 'commitAnalysis'
          }
        })
        // 过滤掉状态不为success的文件
        apiFiles = apiFiles.filter((item) => item.raw.status === 'success')
        // 将提交分析文件添加到总文件列表中
        this.files = this.files.filter((f) => f.category !== 'commitAnalysis').concat(apiFiles)
        this.commitAnalysisFiles = apiFiles
      } catch (error) {
        console.error('获取提交记录分析报告失败：', error)
      }
    },
    async fetchCommitDetailsFiles() {
      try {
        const res = await commitsDetailsFileList()
        // 假设 res.data 就是文件数组
        let apiFiles = res.data.map((item) => {
          const extMatch = item.file_path.match(/\.([a-zA-Z0-9]+)$/)
          const ext = extMatch ? extMatch[1] : (item.file_type || '').toLowerCase()
          const tags = ext === 'csv' ? ['可预览'] : []

          // 处理时间字段，优先使用updated_at，如果无效则使用uploaded_at
          let timeValue = item.uploaded_at
          if (
            item.updated_at &&
            item.updated_at.Valid &&
            item.updated_at.Time !== '0001-01-01T00:00:00Z'
          ) {
            timeValue = item.updated_at.Time
          }

          return {
            name: item.file_name,
            path: item.file_path,
            type: ext,
            modifiedTime: new Date(timeValue),
            main_tags: ['提交记录明细'],
            tags,
            raw: item,
            category: 'commitDetails'
          }
        })
        // 过滤掉状态不为success的文件
        apiFiles = apiFiles.filter((item) => item.raw.status === 'success')
        // 将明细文件添加到总文件列表中
        this.files = this.files.filter((f) => f.category !== 'commitDetails').concat(apiFiles)
        this.commitDetailFiles = apiFiles
      } catch (error) {
        console.error('获取提交记录明细文件失败：', error)
      }
    },
    async fetchContributionChartFiles() {
      try {
        const res = await contributionChartFiles()
        // 假设 res.data 就是文件数组
        let apiFiles = res.data.map((item) => {
          const extMatch = item.file_path.match(/\.([a-zA-Z0-9]+)$/)
          const ext = extMatch ? extMatch[1] : (item.file_type || '').toLowerCase()
          const tags = ['图片文件']

          // 处理时间字段，优先使用updated_at，如果无效则使用uploaded_at
          let timeValue = item.uploaded_at
          if (
            item.updated_at &&
            item.updated_at.Valid &&
            item.updated_at.Time !== '0001-01-01T00:00:00Z'
          ) {
            timeValue = item.updated_at.Time
          }

          return {
            name: item.file_name,
            path: item.file_path,
            type: ext,
            modifiedTime: new Date(timeValue),
            main_tags: ['仓库提交贡献榜'],
            tags,
            raw: item,
            category: 'contributionChart'
          }
        })
        // 过滤掉状态不为success的文件
        apiFiles = apiFiles.filter((item) => item.raw.status === 'success')
        // 将贡献榜文件添加到总文件列表中
        this.files = this.files.filter((f) => f.category !== 'contributionChart').concat(apiFiles)
        this.contributionChartFiles = apiFiles
      } catch (error) {
        console.error('获取仓库提交贡献榜文件失败：', error)
      }
    },
    async fetchHeatmapFiles() {
      try {
        const res = await heatmapFiles()
        // 假设 res.data 就是文件数组
        let apiFiles = res.data.map((item) => {
          const extMatch = item.file_path.match(/\.([a-zA-Z0-9]+)$/)
          const ext = extMatch ? extMatch[1] : (item.file_type || '').toLowerCase()
          const tags = ['图片文件']

          // 处理时间字段，优先使用updated_at，如果无效则使用uploaded_at
          let timeValue = item.uploaded_at
          if (
            item.updated_at &&
            item.updated_at.Valid &&
            item.updated_at.Time !== '0001-01-01T00:00:00Z'
          ) {
            timeValue = item.updated_at.Time
          }

          return {
            name: item.file_name,
            path: item.file_path,
            type: ext,
            modifiedTime: new Date(timeValue),
            main_tags: ['提交活跃度·热力图'],
            tags,
            raw: item,
            category: 'activityHeatmap'
          }
        })
        // 过滤掉状态不为success的文件
        apiFiles = apiFiles.filter((item) => item.raw.status === 'success')
        // 将热力图文件添加到总文件列表中
        this.files = this.files.filter((f) => f.category !== 'activityHeatmap').concat(apiFiles)
        this.activityHeatmapFiles = apiFiles
      } catch (error) {
        console.error('获取提交活跃度·热力图文件失败：', error)
      }
    },
    refreshAllReports() {
      this.fetchCodeReports()
      this.fetchCommitAnalysisReports()
      this.fetchCommitDetailsFiles()
      this.fetchContributionChartFiles()
      this.fetchHeatmapFiles()
      this.fetchWeeklyReportFiles()
    },
    // 选择目录
    async selectDirectory() {
      try {
        // 调用Electron的对话框API选择目录
        const result = await window.electron.invoke('dialog:openDirectory', {
          title: '选择枢纽目录',
          properties: ['openDirectory']
        })

        if (!result.canceled && result.filePaths.length > 0) {
          this.selectedDirectory = result.filePaths[0]
          this.initialLoad = false
          await this.loadDirectoryFiles(this.selectedDirectory)
        }
      } catch (error) {
        console.error('选择目录失败:', error)
      }
    },

    // 加载目录中的文件
    async loadDirectoryFiles(dirPath) {
      try {
        // 使用IPC调用读取目录内容
        // const fs = await window.electron.fs; // 移除未使用的 fs
        // const path = await window.electron.path; // 移除未使用的 path

        // 实际项目中应该使用以下代码读取目录
        // const files = await window.electron.readDirectory(dirPath);

        // 由于我们使用模拟数据，这里暂不实际调用
        console.log('读取目录:', dirPath)
        // 保持使用模拟数据
      } catch (error) {
        console.error('读取目录失败:', error)
      }
    },

    // 加载模拟数据
    loadMockData() {
      // 模拟文件数据
      this.files = [
        {
          name: '项目架构分析报告.md',
          path: '/path/to/项目架构分析报告.md',
          type: 'md',
          size: 1024 * 15,
          category: 'codeReport',
          main_tags: ['智能体自动生成'],
          tags: ['来自张三', '长文本', '支持推送'],
          modifiedTime: new Date(2023, 9, 15, 14, 30)
        },
        {
          name: '代码质量评估.docx',
          path: '/path/to/代码质量评估.docx',
          type: 'docx',
          size: 1024 * 45,
          category: 'codeReport',
          main_tags: ['用户手动生成'],
          tags: ['来自李四', '支持推送'],
          modifiedTime: new Date(2023, 9, 16, 9, 15)
        },
        {
          name: '性能优化建议.md',
          path: '/path/to/性能优化建议.md',
          type: 'md',
          size: 1024 * 8,
          category: 'codeReport',
          main_tags: ['智能体自动生成'],
          modifiedTime: new Date(2023, 9, 17, 11, 45)
        },
        {
          name: '代码修改明细_2023-10-15.csv',
          path: '/path/to/代码修改明细_2023-10-15.csv',
          type: 'csv',
          size: 1024 * 12,
          category: 'commitDetails',
          tags: [],
          modifiedTime: new Date(2023, 9, 15, 18, 20)
        },
        {
          name: '代码修改明细_2023-10-16.csv',
          path: '/path/to/代码修改明细_2023-10-16.csv',
          type: 'csv',
          size: 1024 * 9,
          category: 'commitDetails',
          main_tags: [],
          tags: [],
          modifiedTime: new Date(2023, 9, 16, 17, 30)
        },
        {
          name: '仓库提交贡献榜.png',
          path: '/path/to/仓库提交贡献榜.png',
          type: 'png',
          size: 1024 * 120,
          category: 'contributionChart',
          main_tags: [],
          tags: [],
          modifiedTime: new Date(2023, 9, 18, 10, 0)
        },
        {
          name: '提交活跃度热力图.png',
          path: '/path/to/提交活跃度热力图.png',
          type: 'png',
          size: 1024 * 95,
          category: 'activityHeatmap',
          main_tags: [],
          tags: [],
          modifiedTime: new Date(2023, 9, 18, 11, 30)
        },
        {
          name: '提交记录分析报告.docx',
          path: '/path/to/提交记录分析报告.docx',
          type: 'docx',
          size: 1024 * 30,
          category: 'commitAnalysis',
          main_tags: [],
          tags: ['支持推送'],
          modifiedTime: new Date(2023, 9, 18, 15, 45)
        }
      ]

      // 设置初始加载完成
      this.initialLoad = false
    },

    // 预览文件
    async previewFile(file) {
      this.selectedFile = file
      this.previewDialog = true
      this.fileContent = null
      this.renderedMarkdown = ''
      this.isLargeFile = false
      this.csvCurrentPage = 1
      this.mdCurrentChunk = 0
      this.csvLoading = false
      this.mdLoading = false

      // 1. Markdown 文件：通过 IPC 读取并渲染
      if (file.type === 'md') {
        this.mdLoading = true
        try {
          console.log('读取 Markdown 文件：', file.path)
          const raw = await window.electron.readFile(file.path)
          this.fileContent = raw

          // 检测是否为大文件（超过80KB）
          if (raw.length > this.mdChunkSize) {
            this.isLargeFile = true
            this.mdTotalChunks = Math.ceil(raw.length / this.mdChunkSize)
            console.log(
              `大MD文件检测: ${Math.round(raw.length / 1024)}KB, 分为${this.mdTotalChunks}块`
            )
          } else {
            this.renderedMarkdown = this.md.render(raw)
            // 处理本地图片
            await this.processLocalImages(file.path)
          }
        } catch (err) {
          console.error('加载 Markdown 失败：', err)
          this.fileContent = `读取Markdown文件失败: ${err.message}`
        } finally {
          this.mdLoading = false
        }
        return
      } else if (file.type === 'docx') {
        if (confirm('是否在外部应用中打开Docx文档？')) {
          const appPath = await this.getAppPath('Microsoft Word')
          if (appPath) {
            window.electron.shell.openPath(appPath)
          } else {
            // 未找到，通过默认应用打开
            window.electron.shell.openPath(file.path)
          }
          this.fileContent = `无法读取${file.type}格式文件的内容，通过外部打开`
          return
        }
        this.previewDialog = false
        return
      } else if (file.type === 'xlsx' || file.type === 'xls') {
        if (confirm('是否在外部应用中打开Xlsx表格？')) {
          const appPath = await this.getAppPath('Microsoft Excel')
          if (appPath) {
            window.electron.shell.openPath(appPath)
          } else {
            // 未找到，通过默认应用打开
            window.electron.shell.openPath(file.path)
          }
          this.fileContent = `无法读取${file.type}格式文件的内容，通过外部打开`
          return
        }
        this.previewDialog = false
        return
      }

      // 2. CSV 文件：通过 IPC 读取并解析
      if (file.type === 'csv') {
        this.csvLoading = true
        try {
          console.log('读取 CSV 文件：', file.path)
          const raw = await window.electron.readFile(file.path)
          this.fileContent = raw

          // 使用异步解析避免阻塞UI
          await this.parseCsvContentAsync(raw)
        } catch (err) {
          console.error('加载 CSV 失败：', err)
          this.fileContent = `读取CSV文件失败: ${err.message}`
        } finally {
          this.csvLoading = false
        }
        return
      }

      // 3. 图片文件：使用专门的图片读取接口
      if (['png', 'jpg', 'jpeg'].includes(file.type)) {
        try {
          // 使用新的readImageBlob接口读取图片
          const imageDataUrl = await window.electron.readImageBlob(file.path)
          if (imageDataUrl) {
            this.fileContent = imageDataUrl
            console.log('图片预览成功加载')
          } else {
            this.fileContent = '无法读取图片文件'
          }
        } catch (err) {
          console.error('读取图片文件失败：', err)
          this.fileContent = `无法预览图片: ${err.message}`
        }
        return
      }

      // 4. 其它类型继续原有模拟逻辑
      setTimeout(() => {
        this.fileContent = `无法读取${file.type}格式文件的内容，通过外部打开`
      }, 500)
    },

    // 图片加载成功处理
    handleImageLoad(event) {
      console.log('图片加载成功：', event.target.src)
    },
    // 图片加载错误处理
    handleImageError(event) {
      console.error('图片加载失败：', event.target.src)
      this.fileContent = '无法预览图片：图片文件可能已损坏或不存在'
    },
    // 新增方法来设置 csvFilteredIndexes，避免在计算属性中产生副作用
    setCsvFilteredIndexes(indexes) {
      this.csvFilteredIndexes = indexes
    },

    // 在外部打开文件
    async openFile(file) {
      // 1. 校验输入
      if (!file) {
        if (!confirm(`请选择一个文件`)) return
        return
      }

      // 2. 组装路径
      let url = file.path
      const platform = await window.electron.platform
      if (platform !== 'win32') {
        // 非 Windows 平台前面补 '/'
        url = '/' + url
      }
      // 目标总是文件本身
      const targetPath = url

      try {
        // 3. 检查路径是否存在
        const exists = await window.electron.checkPathExists(targetPath)
        if (!exists) {
          if (!confirm(`路径不存在: ${targetPath}`)) return
          return
        }

        // 4. 如果有自定义应用映射，优先调用指定应用打开
        // const ext = path.extname(targetPath).toLowerCase()
        // const mapping = this.customAppMapping[ext]
        // if (mapping) {
        //   const appName = mapping[platform]
        //   if (appName) {
        //     try {
        //       const appPath = await this.getAppPath(appName)
        //       const error = await window.electron.openPathWithApp(targetPath, appPath)
        //       if (error) {
        //         if (!confirm(`打开文件失败: ${error}`)) return
        //       }
        //       return
        //     } catch (err) {
        //       console.error('未找到应用程序:', appName, err)
        //     }
        //   }
        // }

        // 5. 默认调用系统方式打开
        console.log('targetPath', targetPath)
        const error = await window.electron.shell.openPath(targetPath)
        if (error) {
          if (!confirm(`打开文件失败: ${error}`)) return
        }
      } catch (err) {
        // 6. catch 所有校验、打开过程中抛出的异常
        if (!confirm(`路径验证失败: ${err.message}`)) return
      }
    },

    // 获取文件图标
    getFileIcon(type) {
      switch (type) {
        case 'md':
          return 'mdi-language-markdown-outline'
        case 'docx':
          return 'mdi-file-word-outline'
        case 'csv':
        case 'xlsx':
        case 'xls':
          return 'mdi-file-delimited-outline'
        case 'png':
        case 'jpg':
        case 'jpeg':
          return 'mdi-image-outline'
        default:
          return 'mdi-file-outline'
      }
    },

    // 获取文件图标颜色
    getFileIconColor(type) {
      switch (type) {
        case 'md':
          return 'blue'
        case 'docx':
          return 'indigo'
        case 'csv':
        case 'xlsx':
        case 'xls':
          return 'green'
        case 'png':
        case 'jpg':
        case 'jpeg':
          return 'orange'
        default:
          return 'grey'
      }
    },

    // 获取文件类型标签颜色
    getFileTypeColor(type) {
      switch (type) {
        case 'md':
          return 'blue'
        case 'docx':
          return 'indigo'
        case 'csv':
          return 'green'
        case 'png':
        case 'jpg':
        case 'jpeg':
          return 'orange'
        default:
          return 'grey'
      }
    },

    formatDate(date) {
      if (!date) return ''
      // 如果传入的是字符串，就转为 Date 对象
      const d = typeof date === 'string' ? new Date(date) : date

      // 使用 UTC 方法，直接取 2025-05-24T00:40:33Z 中的年月日时分
      const Y = d.getUTCFullYear()
      const M = String(d.getUTCMonth() + 1).padStart(2, '0')
      const D = String(d.getUTCDate()).padStart(2, '0')
      const h = String(d.getUTCHours()).padStart(2, '0')
      const m = String(d.getUTCMinutes()).padStart(2, '0')

      return `${Y}-${M}-${D} ${h}:${m}`
    },

    // 解析CSV内容
    parseCsvContent(csvText) {
      if (!csvText || typeof csvText !== 'string') {
        this.csvHeaders = []
        this.csvData = []
        return
      }

      try {
        // 按行分割，过滤空行
        const lines = csvText.split('\n').filter((line) => line.trim())

        if (lines.length === 0) {
          this.csvHeaders = []
          this.csvData = []
          return
        }

        // 改进的CSV行解析函数，更好地处理引号和逗号
        const parseCSVLine = (line) => {
          const result = []
          let current = ''
          let inQuotes = false
          let i = 0

          while (i < line.length) {
            const char = line[i]

            if (char === '"') {
              if (inQuotes && i + 1 < line.length && line[i + 1] === '"') {
                // 处理双引号转义 ("")
                current += '"'
                i += 2
                continue
              } else {
                // 切换引号状态
                inQuotes = !inQuotes
              }
            } else if (char === ',' && !inQuotes) {
              // 在引号外遇到逗号，分割字段
              result.push(current.trim())
              current = ''
            } else {
              current += char
            }
            i++
          }

          // 添加最后一个字段
          result.push(current.trim())

          // 清理字段值，移除首尾的引号
          return result.map((field) => {
            if (field.startsWith('"') && field.endsWith('"')) {
              return field.slice(1, -1)
            }
            return field
          })
        }

        // 第一行作为表头，确定总列数
        this.csvHeaders = parseCSVLine(lines[0])
        const totalColumns = this.csvHeaders.length
        console.log('CSV表头解析完成，总列数:', totalColumns)

        // 处理数据行，考虑行内换行的情况
        this.csvData = []
        let currentRow = []
        let lineIndex = 1 // 从第二行开始（跳过表头）

        while (lineIndex < lines.length) {
          // 解析当前行
          const parsedFields = parseCSVLine(lines[lineIndex])

          // 将解析出的字段添加到当前行
          currentRow = currentRow.concat(parsedFields)

          // 检查当前行是否已经达到或超过总列数
          if (currentRow.length >= totalColumns) {
            // 如果超出总列数，截断多余部分
            if (currentRow.length > totalColumns) {
              currentRow = currentRow.slice(0, totalColumns)
            }

            // 添加完整行到数据集
            this.csvData.push(currentRow)

            // 重置当前行，准备处理下一行数据
            currentRow = []
          }

          // 移动到下一行
          lineIndex++
        }

        // 处理最后一个不完整行（如果有）
        if (currentRow.length > 0) {
          // 填充不足的列
          while (currentRow.length < totalColumns) {
            currentRow.push('')
          }
          this.csvData.push(currentRow)
        }

        console.log('CSV解析完成:', {
          headers: this.csvHeaders,
          dataRows: this.csvData.length,
          sampleRow: this.csvData[0]
        })
      } catch (err) {
        console.error('CSV解析失败:', err)
        this.csvHeaders = ['解析错误']
        this.csvData = [[`CSV解析失败: ${err.message}`]]
      }
    },

    // 异步解析 CSV 内容（避免阻塞UI）
    async parseCsvContentAsync(csvText) {
      if (!csvText || typeof csvText !== 'string') {
        this.csvHeaders = []
        this.csvData = []
        this.csvTotalRows = 0
        return
      }

      try {
        // 按行分割，过滤空行
        const lines = csvText.split('\n').filter((line) => line.trim())

        if (lines.length === 0) {
          this.csvHeaders = []
          this.csvData = []
          this.csvTotalRows = 0
          return
        }

        // 解析表头
        this.csvHeaders = this.parseCSVLine(lines[0])
        this.csvData = []
        this.csvTotalRows = lines.length - 1

        // 检测是否为大文件（超过1000行）
        if (this.csvTotalRows > 1000) {
          this.isLargeFile = true
          console.log(`大CSV文件检测: ${this.csvTotalRows}行数据`)
        }

        // 分批解析数据行，避免阻塞UI
        const batchSize = 500
        const totalColumns = this.csvHeaders.length
        let currentRow = []
        let lineIndex = 1

        while (lineIndex < lines.length) {
          const batchEnd = Math.min(lineIndex + batchSize, lines.length)
          const batch = []

          for (let i = lineIndex; i < batchEnd; i++) {
            const parsedFields = this.parseCSVLine(lines[i])
            currentRow = currentRow.concat(parsedFields)

            if (currentRow.length >= totalColumns) {
              if (currentRow.length > totalColumns) {
                currentRow = currentRow.slice(0, totalColumns)
              }
              batch.push(currentRow)
              currentRow = []
            }
          }

          this.csvData.push(...batch)
          lineIndex = batchEnd

          // 让出控制权，避免阻塞UI
          if (lineIndex < lines.length) {
            await new Promise((resolve) => setTimeout(resolve, 10))
          }
        }

        // 处理最后一个不完整行
        if (currentRow.length > 0) {
          while (currentRow.length < totalColumns) {
            currentRow.push('')
          }
          this.csvData.push(currentRow)
        }

        console.log('CSV 异步解析完成：', {
          headers: this.csvHeaders.length,
          rows: this.csvData.length,
          totalRows: this.csvTotalRows
        })
      } catch (err) {
        console.error('CSV异步解析失败:', err)
        this.csvHeaders = ['解析错误']
        this.csvData = [[`CSV解析失败: ${err.message}`]]
      }
    },

    // CSV行解析辅助方法
    parseCSVLine(line) {
      const result = []
      let current = ''
      let inQuotes = false
      let i = 0

      while (i < line.length) {
        const char = line[i]

        if (char === '"') {
          if (inQuotes && i + 1 < line.length && line[i + 1] === '"') {
            current += '"'
            i += 2
            continue
          } else {
            inQuotes = !inQuotes
          }
        } else if (char === ',' && !inQuotes) {
          result.push(current.trim())
          current = ''
        } else {
          current += char
        }
        i++
      }

      result.push(current.trim())

      return result.map((field) => {
        if (field.startsWith('"') && field.endsWith('"')) {
          return field.slice(1, -1)
        }
        return field
      })
    },

    // MD文件分块导航
    prevMdChunk() {
      if (this.mdCurrentChunk > 0) {
        this.mdCurrentChunk--

        // 如果当前有搜索文本，切换块时自动刷新搜索结果
        if (this.mdSearchText && this.mdSearchText.length >= 3 && this.fileContent) {
          this.isSearching = true
          this.asyncSearchInMarkdown(
            this.fileContent.toLowerCase(),
            this.mdSearchText.toLowerCase(),
            true
          )
        }
      }
    },

    nextMdChunk() {
      if (this.mdCurrentChunk < this.mdTotalChunks - 1) {
        this.mdCurrentChunk++

        // 如果当前有搜索文本，切换块时自动刷新搜索结果
        if (this.mdSearchText && this.mdSearchText.length >= 3 && this.fileContent) {
          this.isSearching = true
          this.asyncSearchInMarkdown(
            this.fileContent.toLowerCase(),
            this.mdSearchText.toLowerCase(),
            true
          )
        }
      }
    },

    // CSV分页导航
    prevCsvPage() {
      if (this.csvCurrentPage > 1) {
        this.csvCurrentPage--
      }
    },

    nextCsvPage() {
      if (this.csvCurrentPage < this.csvTotalPages) {
        this.csvCurrentPage++
      }
    },

    // 获取原始行索引（用于显示行号）
    getOriginalRowIndex(filteredIndex) {
      return this.csvFilteredIndexes[filteredIndex] || filteredIndex
    },

    // 高亮搜索文本
    highlightSearchText(text) {
      if (!this.csvSearchText || !text) {
        return text
      }

      const searchText = this.csvSearchText.toLowerCase()
      const textLower = text.toLowerCase()

      if (!textLower.includes(searchText)) {
        return text
      }

      // 使用正则表达式进行大小写不敏感的替换
      const regex = new RegExp(
        `(${this.csvSearchText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`,
        'gi'
      )
      return text.replace(
        regex,
        '<mark style="background-color: #ffeb3b; padding: 1px 2px; border-radius: 2px;">$1</mark>'
      )
    },

    // MD文件搜索功能 - 支持全区块搜索 (异步实现，避免UI卡死)
    searchInMarkdown() {
      if (!this.mdSearchText || !this.fileContent) {
        this.mdSearchResults = []
        this.mdCurrentSearchIndex = 0
        return
      }

      // 若搜索文本为空，则不启动搜索
      if (!this.mdSearchText || this.mdSearchText.length < 1) {
        this.mdSearchResults = []
        this.mdCurrentSearchIndex = 0
        this.isSearching = false
        return
      }

      // 设置搜索状态
      this.isSearching = true
      const searchText = this.mdSearchText.toLowerCase()
      const content = this.fileContent.toLowerCase()

      // 清空之前的搜索结果
      this.mdSearchResults = []
      this.mdCurrentSearchIndex = 0

      // 异步搜索实现 - 如果是大文件模式且当前不在第一块，从当前块开始搜索
      const shouldStartFromCurrentChunk = this.isLargeFile && this.mdCurrentChunk > 0
      this.asyncSearchInMarkdown(content, searchText, shouldStartFromCurrentChunk)
    },

    // 异步搜索实现，分批处理避免UI阻塞
    asyncSearchInMarkdown(content, searchText, fromChunkChange = false) {
      // 取消之前的搜索任务（如果存在）
      if (this.searchTask) {
        clearTimeout(this.searchTask)
      }

      const results = []
      const maxResults = 300 // 最大搜索结果数量限制
      const chunkSize = 100000 // 每次处理的字符数
      const totalLength = content.length

      // 如果是块切换触发的搜索或从当前块开始搜索，优先从当前块开始搜索
      // 否则从文件开头搜索
      let startIndex = fromChunkChange ? this.mdCurrentChunk * this.mdChunkSize : 0
      let hasSearchedFromBeginning = !fromChunkChange // 标记是否已从文件开头搜索过
      const originalStartIndex = startIndex // 记录原始起始位置，避免重复搜索

      // 创建异步搜索函数
      const processChunk = () => {
        // 如果搜索文本已更改，则停止当前搜索
        if (this.mdSearchText.toLowerCase() !== searchText) {
          this.isSearching = false
          return
        }

        // 如果已达到最大结果数量，停止搜索
        if (results.length >= maxResults) {
          this.mdSearchResults = [...results]
          this.isSearching = false
          console.log(`搜索结果超过${maxResults}个，已自动停止搜索`)
          return
        }

        // 计算本次处理的结束位置
        let endIndex = Math.min(startIndex + chunkSize, totalLength)
        // 仅在 originalStartIndex>0 时限制至初始起点，避免第一页（0）被错误收缩为 0
        if (startIndex === 0 && originalStartIndex > 0) {
          endIndex = Math.min(endIndex, originalStartIndex)
        }
        let index = startIndex

        // 在当前块中搜索
        const startTime = performance.now()
        while (index < endIndex) {
          const foundIndex = content.indexOf(searchText, index)
          if (foundIndex === -1 || foundIndex >= endIndex) break

          // 计算所在的块索引
          const chunkIndex = Math.floor(foundIndex / this.mdChunkSize)
          results.push({
            globalIndex: foundIndex,
            chunkIndex: chunkIndex,
            localIndex: foundIndex % this.mdChunkSize
          })

          index = foundIndex + searchText.length

          // 如果已达到最大结果数量，提前结束当前循环
          if (results.length >= maxResults) {
            break
          }

          // 如果单次循环处理时间过长，中断并让出主线程
          if (performance.now() - startTime > 50) {
            break
          }
        }

        // 更新搜索结果
        this.mdSearchResults = [...results]

        // 如果是第一次找到结果且不是块切换触发的搜索，跳转到第一个结果
        if (results.length > 0 && this.mdCurrentSearchIndex === 0 && !fromChunkChange) {
          this.jumpToSearchResult(0)
        }

        // 继续处理下一块或完成搜索
        if (index < totalLength && results.length < maxResults) {
          startIndex = index
          this.searchTask = setTimeout(processChunk, 0) // 使用setTimeout让出主线程
        } else if (!hasSearchedFromBeginning && results.length < maxResults) {
          // 如果从当前块开始搜索已到文件末尾，但还没搜索过文件开头，则从开头继续搜索
          startIndex = 0
          hasSearchedFromBeginning = true
          this.searchTask = setTimeout(processChunk, 0)
        } else {
          // 搜索完成
          this.isSearching = false
        }
      }

      // 开始异步搜索
      this.searchTask = setTimeout(processChunk, 0)
    },

    // 高亮MD搜索文本 - 支持跨块搜索
    highlightMarkdownSearchText(html) {
      if (!this.mdSearchText || !html) {
        return html
      }

      const searchText = this.mdSearchText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const regex = new RegExp(`(${searchText})`, 'gi')
      let localMatchIndex = 0

      return html.replace(regex, (match, p1) => {
        // 找到当前块中对应的搜索结果索引
        const currentChunkResults = this.mdSearchResults.filter(
          (result) => result.chunkIndex === this.mdCurrentChunk
        )

        const globalResultIndex = this.mdSearchResults.findIndex(
          (result) =>
            result.chunkIndex === this.mdCurrentChunk &&
            currentChunkResults.indexOf(result) === localMatchIndex
        )

        const isCurrentResult =
          globalResultIndex !== -1 && globalResultIndex === this.mdCurrentSearchIndex
        const highlightClass = isCurrentResult ? 'md-search-current' : 'md-search-highlight'
        const result = `<span class="${highlightClass}" data-search-index="${globalResultIndex}">${p1}</span>`
        localMatchIndex++
        return result
      })
    },

    // 检查是否为当前搜索结果
    isCurrentSearchResult(matchIndex) {
      if (this.mdSearchResults.length === 0) return false
      return matchIndex === this.mdCurrentSearchIndex
    },

    // 处理本地图片
    async processLocalImages(markdownFilePath) {
      try {
        // 获取markdown文件所在目录
        const path = window.electron.path
        const markdownDir = path.dirname(markdownFilePath)

        // 查找所有标记为本地图片的元素
        await this.$nextTick()

        // 使用setTimeout确保DOM已更新
        setTimeout(async () => {
          const localImages = document.querySelectorAll('img[src^="local-image://"]')

          for (const img of localImages) {
            try {
              const originalSrc = img.getAttribute('data-original-src')
              if (!originalSrc) continue

              console.log('处理本地图片原始路径:', originalSrc)

              // 解析相对路径为绝对路径
              let imagePath
              if (path.isAbsolute(originalSrc)) {
                imagePath = originalSrc
              } else {
                imagePath = path.resolve(markdownDir, originalSrc)
              }

              // 修复：在 Windows 系统下将反斜杠转换为正斜杠，避免 URL 编码问题
              imagePath = imagePath.replace(/\\/g, '/')

              console.log('解析后的图片路径:', imagePath)

              // 检查路径是否存在空格或特殊字符
              if (imagePath.includes(' ') || imagePath.includes('%')) {
                console.log('检测到包含空格或特殊字符的路径，进行规范化处理')
                // 对于包含空格的路径，确保路径被正确处理
                // 不进行URL编码，因为readImageBlob应该接收原始文件系统路径
                imagePath = path.normalize(imagePath)
                console.log('规范化后的路径:', imagePath)
              }

              console.log('最终加载本地图片路径:', imagePath)

              // 使用readImageBlob读取图片并转换为base64
              const imageDataUrl = await window.electron.readImageBlob(imagePath)

              if (imageDataUrl) {
                img.src = imageDataUrl
                img.removeAttribute('data-original-src')
                img.classList.remove('local-image-placeholder')
                console.log('本地图片加载成功:', originalSrc, '-> 数据长度:', imageDataUrl.length)
              } else {
                // 图片加载失败，显示占位符
                img.alt = `图片加载失败: ${originalSrc}`
                img.classList.add('local-image-error')
                console.warn('本地图片加载失败:', originalSrc, '最终路径:', imagePath)
              }
            } catch (error) {
              console.error('处理本地图片时出错:', error, '原始路径:', img.getAttribute('data-original-src'))
              img.alt = `图片加载出错: ${img.getAttribute('data-original-src')}`
              img.classList.add('local-image-error')
            }
          }
        }, 100)
      } catch (error) {
        console.error('处理本地图片时出错:', error)
      }
    },

    // 上一个搜索结果
    prevSearchResult() {
      if (this.mdSearchResults.length === 0) return

      this.mdCurrentSearchIndex =
        this.mdCurrentSearchIndex > 0
          ? this.mdCurrentSearchIndex - 1
          : this.mdSearchResults.length - 1

      this.jumpToSearchResult(this.mdCurrentSearchIndex)
    },

    // 下一个搜索结果
    nextSearchResult() {
      if (this.mdSearchResults.length === 0) return

      this.mdCurrentSearchIndex =
        this.mdCurrentSearchIndex < this.mdSearchResults.length - 1
          ? this.mdCurrentSearchIndex + 1
          : 0

      this.jumpToSearchResult(this.mdCurrentSearchIndex)
    },

    // 跳转到指定搜索结果
    jumpToSearchResult(resultIndex) {
      if (!this.mdSearchResults[resultIndex]) return

      const result = this.mdSearchResults[resultIndex]

      // 如果是大文件模式，需要切换到对应的块
      if (this.isLargeFile && this.mdTotalChunks > 1) {
        if (this.mdCurrentChunk !== result.chunkIndex) {
          this.mdCurrentChunk = result.chunkIndex
          // 等待块切换完成后再滚动
          this.$nextTick(() => {
            setTimeout(() => {
              this.scrollToSearchResult()
            }, 100)
          })
          return
        }
      }

      // 强制重新渲染高亮
      this.$forceUpdate()
      this.scrollToSearchResult()
    },

    // 处理搜索框键盘事件
    handleSearchKeydown(event) {
      if (!this.mdSearchText || this.mdSearchResults.length === 0) return

      if (event.key === 'Enter') {
        event.preventDefault()
        if (event.shiftKey) {
          // Shift + Enter: 上一个结果
          this.prevSearchResult()
        } else {
          // Enter: 下一个结果
          this.nextSearchResult()
        }
      }
    },

    // 滚动到当前搜索结果
    scrollToSearchResult() {
      this.$nextTick(() => {
        // 等待DOM更新后再查找元素
        setTimeout(() => {
          const currentElement = document.querySelector(
            `[data-search-index="${this.mdCurrentSearchIndex}"]`
          )
          if (currentElement) {
            currentElement.scrollIntoView({
              behavior: 'smooth',
              block: 'center',
              inline: 'nearest'
            })
          }
        }, 50)
      })
    },

    // 启动定时刷新任务
    startRefreshTimer() {
      // 防止重复启动定时器
      if (this.refreshTimer !== null) {
        console.log('文件列表定时器已在运行，跳过启动')
        return
      }

      console.log('启动文件列表自动刷新定时器')
      // 启动定时刷新，每5秒刷新一次文件列表
      this.refreshTimer = setInterval(() => {
        this.refreshAllReports()
      }, 5000)

      console.log('文件列表自动刷新定时任务已启动')
    },

    // 清理刷新定时器
    clearRefreshTimer() {
      if (this.refreshTimer !== null) {
        console.log('停止文件列表自动刷新定时器')
        clearInterval(this.refreshTimer)
        this.refreshTimer = null
        console.log('文件列表自动刷新定时任务已清除')
      } else {
        console.log('文件列表定时器未运行，无需停止')
      }
    },

    // 清理所有定时器
    clearAllTimers() {
      try {
        // 清理刷新定时器
        this.clearRefreshTimer()

        // 清理调整大小定时器
        if (this.resizeTimer) {
          clearTimeout(this.resizeTimer)
          this.resizeTimer = null
        }

        // 清理搜索任务定时器
        if (this.searchTask) {
          clearTimeout(this.searchTask)
          this.searchTask = null
        }

        console.log('GitResearch 所有定时任务已清理完毕')
      } catch (error) {
        console.error('清理定时器时发生错误:', error)
      }
    },

    // ──────────────────────────────────────────────────
    // spec-003 reader tab 系统处理函数
    // ──────────────────────────────────────────────────
    /** 单击文件：替换 preview tab；如无 preview 则新建 */
    fpHandlePreviewFile(file) {
      const previewIdx = this.openTabs.findIndex((t) => t.isPreview)
      const existingIdx = this.openTabs.findIndex((t) => t.file.path === file.path)

      // 已在 tab 中：直接 activate
      if (existingIdx >= 0) {
        this.activeTabId = this.openTabs[existingIdx].id
        return
      }

      const newTab = {
        id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        isPreview: true,
        readerState: {}
      }

      if (previewIdx >= 0) {
        // 替换现有 preview tab
        this.openTabs.splice(previewIdx, 1, newTab)
      } else {
        this.openTabs.push(newTab)
      }
      this.activeTabId = newTab.id
      // 同步触发现有 previewFile 逻辑（取内容、解析等）
      this.previewFile(file)
    },

    /** 双击文件 / Enter：钉住为永久 tab */
    fpHandlePinFile(file) {
      const existingIdx = this.openTabs.findIndex((t) => t.file.path === file.path)
      if (existingIdx >= 0) {
        // 已在 tab：升级 preview → pinned
        this.openTabs[existingIdx].isPreview = false
        this.activeTabId = this.openTabs[existingIdx].id
      } else {
        // 新建永久 tab
        const newTab = {
          id: `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          file,
          isPreview: false,
          readerState: {}
        }
        this.openTabs.push(newTab)
        this.activeTabId = newTab.id
        this.previewFile(file)
      }
    },

    /** × 关闭 tab：焦点跳右侧；右侧无则左侧；都无则 null */
    fpHandleCloseTab(id) {
      const idx = this.openTabs.findIndex((t) => t.id === id)
      if (idx < 0) return
      const wasActive = this.activeTabId === id
      this.openTabs.splice(idx, 1)
      if (wasActive) {
        if (this.openTabs[idx]) {
          this.activeTabId = this.openTabs[idx].id // 右侧
        } else if (this.openTabs[idx - 1]) {
          this.activeTabId = this.openTabs[idx - 1].id // 左侧
        } else {
          this.activeTabId = null
        }
      }
    },

    /** 切换 active tab */
    fpHandleSetActiveTab(id) {
      this.activeTabId = id
      // 同步触发 previewFile 以保证 fileContent 更新
      const tab = this.openTabs.find((t) => t.id === id)
      if (tab && (!this.selectedFile || this.selectedFile.path !== tab.file.path)) {
        this.previewFile(tab.file)
      }
    },

    /** 双击 tab 钉住（升级 preview → pinned） */
    fpHandlePinTab(id) {
      const tab = this.openTabs.find((t) => t.id === id)
      if (tab) tab.isPreview = false
    },

    /** 全屏切换 */
    fpToggleFullscreen() {
      this.isFullscreen = !this.isFullscreen
    },

    /** TOC 章节跳转 */
    fpHandleTocJump(headingId) {
      const el = document.getElementById(headingId)
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' })
        this.tocOpen = false // 跳转后关闭 TOC 浮层（决策）
      }
    },

    /** accordion 分组展开 / 折叠切换 */
    fpHandleCategoryToggle(category) {
      const idx = this.expandedCategories.indexOf(category)
      if (idx >= 0) {
        this.expandedCategories.splice(idx, 1)
      } else {
        this.expandedCategories.push(category)
      }
    },

    /** 全局快捷键：Cmd/Ctrl+\ 切全屏；Esc 退出全屏 */
    fpHandleKeydown(e) {
      const isMac = navigator.platform.toLowerCase().includes('mac')
      const cmdKey = isMac ? e.metaKey : e.ctrlKey
      if (cmdKey && e.key === '\\') {
        e.preventDefault()
        this.fpToggleFullscreen()
      } else if (e.key === 'Escape' && this.isFullscreen) {
        this.isFullscreen = false
      }
    }
  }
}
</script>

<style scoped>
[v-cloak] {
  display: none;
}

.research-container {
  width: 100%;
  max-width: 1280px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 24px;
  animation: fadeIn 0.6s ease-out;
}

.research-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 24px;
  animation: slideDown 0.5s ease-out;
}

.research-header h2 {
  font-size: 1.6rem;
  font-weight: 500;
  color: rgba(var(--v-theme-on-surface-rgb), 0.87);
  letter-spacing: -0.01em;
  display: flex;
  align-items: center;
  gap: 12px;
}

.subtitle {
  font-size: 1rem;
  font-weight: normal;
  color: rgba(var(--v-theme-on-surface-rgb), 0.6);
}

.research-button {
  background: rgba(var(--v-theme-primary-rgb), 0.9) !important;
  color: white;
  transition: all 0.3s cubic-bezier(0.25, 0.8, 0.25, 1);
  box-shadow: 0 4px 12px rgba(var(--v-theme-primary-rgb), 0.3);
}

.research-button:hover {
  background: rgba(var(--v-theme-primary-rgb), 1) !important;
  transform: scale(1.05);
  box-shadow: 0 6px 16px rgba(var(--v-theme-primary-rgb), 0.4);
}

.refresh-button {
  background: rgba(var(--v-theme-surface-rgb), 0.4);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid rgba(var(--v-theme-on-surface-rgb), 0.08);
  transition: all 0.3s ease;
}

.refresh-button:hover {
  background: rgba(var(--v-theme-surface-rgb), 0.6);
  transform: scale(1.05);
}

.content-card {
  background: rgba(var(--v-theme-surface-rgb), 0.6);
  backdrop-filter: blur(15px);
  -webkit-backdrop-filter: blur(15px);
  border-radius: 12px;
  border: 1px solid rgba(var(--v-theme-on-surface-rgb), 0.08);
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.08);
  transition: all 0.3s ease;
}

.content-card:hover {
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.12);
}

.content-container {
  padding: 24px;
}

/* ============================================================
 * Vuetify v-list-item 是组件，渲染后带自己的 data-v 作用域，
 * 父组件 scoped 样式必须用 :deep() 才能穿透生效。
 * 强制三段式布局：prepend 左 → content 撑开 → append 右。
 * ============================================================ */
:deep(.v-list-item) {
  display: flex !important;
  align-items: center !important;
  justify-content: flex-start !important;
  width: 100% !important;
  max-width: 100% !important;
  box-sizing: border-box;
  border-radius: 8px;
  margin-bottom: 8px;
  padding-left: 16px !important;
  padding-right: 16px !important;
  text-align: left !important;
  transition: background var(--gh-duration-normal) var(--gh-ease);
  animation: fadeInUp 0.5s ease-out forwards;
}

:deep(.v-list-item:hover) {
  background: rgba(var(--v-theme-surface-rgb), 0.8);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
}

/* 左侧 prepend slot */
:deep(.v-list-item__prepend) {
  margin-right: 16px;
  flex-shrink: 0;
}

/* 中间内容区：撑满剩余空间，把 append 挤到最右 */
:deep(.v-list-item__content) {
  flex: 1 1 auto !important;
  min-width: 0 !important;
  text-align: left;
  overflow: hidden;
}

/* 右侧 append slot：固定靠右 */
:deep(.v-list-item__append) {
  margin-left: auto !important;
  flex-shrink: 0 !important;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

:deep(.v-list-item-title) {
  text-align: left !important;
  white-space: nowrap !important;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* subtitle 内的 chips 优雅换行（不影响外层左右布局） */
:deep(.v-list-item-subtitle) {
  display: flex !important;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 6px;
  text-align: left !important;
  white-space: normal !important;
}

:deep(.v-list-item-subtitle) .v-chip {
  margin-left: 0 !important;
}

/* recycle-scroller 容器内的 item 强制铺满 */
.file-scroller :deep(.vue-recycle-scroller__item-view),
.file-scroller :deep(.vue-recycle-scroller__item-wrapper) {
  width: 100%;
}

@keyframes fadeIn {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes slideDown {
  from {
    transform: translateY(-20px);
    opacity: 0;
  }
  to {
    transform: translateY(0);
    opacity: 1;
  }
}

@keyframes fadeInUp {
  from {
    opacity: 0;
    transform: translateY(20px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* 暗色模式适配 */
.v-theme--dark .content-card {
  background: rgba(30, 30, 30, 0.6);
  border: 1px solid rgba(255, 255, 255, 0.08);
}

.v-theme--dark .v-list-item:hover {
  background: rgba(40, 40, 40, 0.8);
}

.v-theme--dark .refresh-button {
  background: rgba(40, 40, 40, 0.4);
  border: 1px solid rgba(255, 255, 255, 0.08);
}

.v-theme--dark .refresh-button:hover {
  background: rgba(40, 40, 40, 0.6);
}
</style>

<style scoped>
.git-research-container {
  padding: 16px;
  height: 100%;
  overflow-y: auto;
}

.placeholder-image {
  width: 250px;
  height: auto;
  display: block;
  margin: auto;
  user-select: none;
  pointer-events: none;
}

.preview-content {
  max-height: 75vh;
  overflow-y: auto;
}

.csv-preview {
  overflow: auto;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  width: 100%;
  max-width: 2500px;
  overflow-x: auto;
  overflow-y: auto;
}

.csv-table {
  width: 2500px;
  min-width: 2500px;
  border-collapse: collapse;
  font-size: 14px;
  background-color: white;
}

.csv-table th {
  background-color: #f8f9fa;
  color: #495057;
  font-weight: 600;
  padding: 12px 8px;
  text-align: left;
  border-bottom: 2px solid #dee2e6;
  border-right: 1px solid #dee2e6;
  position: sticky;
  top: 0;
  z-index: 1;
  white-space: pre-wrap;
  word-wrap: break-word;
  word-break: break-all;
  max-width: 200px;
  min-height: 20px;
  line-height: 1.4;
}

.csv-table td {
  padding: 10px 8px;
  border-bottom: 1px solid #e9ecef;
  border-right: 1px solid #dee2e6;
  vertical-align: top;
  word-break: break-word;
  white-space: pre-wrap;
  word-wrap: break-word;
  word-break: break-all;
  max-width: 200px;
  min-height: 20px;
  line-height: 1.4;
  span {
    color: #282c2f;
  }
}

.csv-table tbody tr:hover {
  background-color: #f8f9fa;
}

.csv-table tbody tr:nth-child(even) {
  background-color: #fdfdfd;
}

.csv-table tbody tr:nth-child(even):hover {
  background-color: #f8f9fa;
}

.csv-container {
  width: 100%;
}

.csv-info-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  background-color: #f8f9fa;
  border-bottom: 1px solid #e9ecef;
  border-radius: 4px 4px 0 0;
}

.csv-stats {
  display: flex;
  align-items: center;
}

.csv-search {
  color: #6c757d;
  background-color: #f8f9fa;
  display: flex;
  align-items: center;
}

.row-number-header {
  width: 60px;
  min-width: 60px;
  background-color: #e9ecef !important;
  text-align: center;
  font-weight: 700;
}

.row-number {
  width: 60px;
  min-width: 60px;
  background-color: #f8f9fa;
  text-align: center;
  font-weight: 500;
  color: #6c757d;
  border-right: 1px solid #dee2e6;
}

.no-results {
  text-align: center;
  padding: 40px 20px;
  color: #6c757d;
  background-color: #f8f9fa;
}

.csv-preview {
  border-radius: 0 0 4px 4px;
}

/* 强制覆盖markdown内容样式 - 使用:deep()穿透 */
:deep(.markdown-preview) {
  color: #2c3e50 !important;
  font-size: 14px !important;
  line-height: 1.6 !important;
  font-family: var(--gh-font-sans) !important;

  /* 横向滚动条，超出宽度时显示 */
  overflow-x: auto;
  overflow-y: hidden; /* 可选：隐藏垂直滚动条 */
}

:deep(.markdown-preview) h1,
:deep(.markdown-preview) h2,
:deep(.markdown-preview) h3,
:deep(.markdown-preview) h4,
:deep(.markdown-preview) h5,
:deep(.markdown-preview) h6 {
  color: #2c3e50 !important;
  margin-top: 24px !important;
  margin-bottom: 16px !important;
  font-weight: 600 !important;
  text-shadow: none !important;
}

:deep(.markdown-preview) h1 {
  font-size: 1.6em !important;
  border-bottom: 1px solid #eaecef !important;
  padding-bottom: 8px !important;
}

:deep(.markdown-preview) h2 {
  font-size: 1.5em !important;
  border-bottom: 1px solid #eaecef !important;
  padding-bottom: 8px !important;
}

:deep(.markdown-preview) h3 {
  font-size: 1.25em !important;
}

:deep(.markdown-preview) h4 {
  font-size: 1.1em !important;
}

:deep(.markdown-preview) a {
  color: #667eea !important;
  text-decoration: none !important;
}

:deep(.markdown-preview) p {
  margin-bottom: 16px !important;
}

:deep(.markdown-preview) img {
  max-width: 100% !important;
  height: auto !important;
  border-radius: 8px !important;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1) !important;
  margin: 16px 0 !important;
  display: block !important;
}

:deep(.markdown-preview) pre {
  background: #f6f8fa !important;
  border-radius: 8px !important;
  padding: 16px !important;
  overflow-x: auto !important;
  margin: 16px 0 !important;
  color: #333 !important;
}

:deep(.markdown-preview) code {
  background: #f6f8fa !important;
  padding: 2px 4px !important;
  border-radius: 4px !important;
  font-family: var(--gh-font-mono) !important;
  color: #333 !important;
}

:deep(.markdown-preview) blockquote {
  background: var(--gh-bg-2) !important;
  padding: var(--gh-space-4) !important;
  border-radius: var(--gh-radius-md) !important;
  margin: 16px 0 !important;
  color: var(--gh-text-3) !important;
}

:deep(.markdown-preview) ul,
:deep(.markdown-preview) ol {
  padding-left: 24px !important;
  margin-bottom: 16px !important;
}

:deep(.markdown-preview) li {
  margin-bottom: 8px !important;
}

:deep(.markdown-preview) table {
  border-collapse: collapse !important;
  width: 100% !important;
  margin: 16px 0 !important;
}

:deep(.markdown-preview) th,
:deep(.markdown-preview) td {
  border: 1px solid #dfe2e5 !important;
  padding: 8px 12px !important;
  text-align: left !important;
}

:deep(.markdown-preview) th {
  background: #f6f8fa !important;
  font-weight: 600 !important;
  color: #333 !important;
}

/* 夜间模式适配 */
@media (prefers-color-scheme: dark) {
  :deep(.markdown-preview) {
    color: #ffffff !important;
    background-color: #1a1a1a !important;
  }

  :deep(.markdown-preview) h1,
  :deep(.markdown-preview) h2,
  :deep(.markdown-preview) h3,
  :deep(.markdown-preview) h4,
  :deep(.markdown-preview) h5,
  :deep(.markdown-preview) h6 {
    color: #ffffff !important;
    border-bottom-color: #404040 !important;
  }

  :deep(.markdown-preview) pre {
    background: #2d2d2d !important;
    color: #ffffff !important;
    border: 1px solid #404040 !important;
  }

  :deep(.markdown-preview) code {
    background: #2d2d2d !important;
    color: #ffffff !important;
    border: 1px solid #404040 !important;
  }

  :deep(.markdown-preview) blockquote {
    background-color: #2a2a2a !important;
    color: #cccccc !important;
  }

  :deep(.markdown-preview) p,
  :deep(.markdown-preview) li,
  :deep(.markdown-preview) td {
    color: #ffffff !important;
  }

  :deep(.markdown-preview) th {
    background: #2d2d2d !important;
    color: #ffffff !important;
    border-color: #404040 !important;
  }

  :deep(.markdown-preview) table,
  :deep(.markdown-preview) th,
  :deep(.markdown-preview) td {
    border-color: #404040 !important;
  }

  :deep(.markdown-preview) a {
    color: #66b3ff !important;
  }

  :deep(.markdown-preview) a:hover {
    color: #99ccff !important;
  }

  :deep(.markdown-preview) ul,
  :deep(.markdown-preview) ol {
    color: #ffffff !important;
  }

  :deep(.markdown-preview) li {
    color: #ffffff !important;
  }
}

:deep(.markdown-preview) img {
  max-width: 30% !important;
  height: auto !important;
  border-radius: 4px !important;
  box-shadow: 0 2px 8px rgba(255, 255, 255, 0.1) !important;
}

/* 本地图片样式保持原有逻辑 */
:deep(.markdown-preview) img.local-image-placeholder {
  background-color: #f8f9fa !important;
  border: 2px dashed #dee2e6 !important;
  padding: 20px !important;
  display: inline-block !important;
  min-width: 200px !important;
  min-height: 100px !important;
  position: relative !important;
  max-width: 30% !important;
  border-radius: 4px !important;
  margin: 10px 0 !important;
}

:deep(.markdown-preview) img.local-image-placeholder::before {
  content: '正在加载图片...' !important;
  position: absolute !important;
  top: 50% !important;
  left: 50% !important;
  transform: translate(-50%, -50%) !important;
  color: #6c757d !important;
  font-size: 14px !important;
}

:deep(.markdown-preview) img.local-image-error {
  background-color: #f8d7da !important;
  border: 2px dashed #dc3545 !important;
  padding: 20px !important;
  border-radius: 4px !important;
  display: inline-block !important;
  min-width: 200px !important;
  min-height: 100px !important;
  color: #721c24 !important;
  font-size: 14px !important;
  text-align: center !important;
  line-height: 1.4 !important;
  max-width: 30% !important;
  margin: 10px 0 !important;
}

/* 夜间模式下的本地图片样式 */
@media (prefers-color-scheme: dark) {
  :deep(.markdown-preview) img.local-image-placeholder {
    background-color: #2a2a2a !important;
    border-color: #555555 !important;
    color: #cccccc !important;
  }

  :deep(.markdown-preview) img.local-image-placeholder::before {
    color: #cccccc !important;
  }

  :deep(.markdown-preview) img.local-image-error {
    background-color: #4a2a2a !important;
    border-color: #aa4444 !important;
    color: #ffcccc !important;
  }
}

pre {
  font-size: 0.9rem;
  white-space: pre-wrap;
  word-break: break-all;
  margin: 0;
}
/* 默认（亮色模式）的样式 */
.hljs {
  background-color: #f5f5f5; /* 亮色背景 */
  color: #333333; /* 亮色文本 */
}

.hljs-keyword {
  color: #1a73e8; /* 亮色模式下关键字颜色 */
}

.hljs-string {
  color: #d14; /* 亮色模式下字符串颜色 */
}

.hljs-comment {
  color: #888; /* 亮色模式下注释颜色 */
}

/* 暗黑模式的样式 */
@media (prefers-color-scheme: dark) {
  .hljs {
    background-color: #000000; /* 暗色背景 */
    color: #dcdcdc; /* 暗色文本 */
  }

  .hljs-keyword {
    color: #ff6347; /* 暗色模式下关键字颜色 */
  }

  .hljs-string {
    color: #32cd32; /* 暗色模式下字符串颜色 */
  }

  .hljs-comment {
    color: #808080; /* 暗色模式下注释颜色 */
  }
}
.preview-content code.hljs {
  white-space: pre !important;
}
.research-container {
  animation: fadeIn 1.5s ease-in-out;
}

.sticky-md-nav {
  position: sticky;
  top: 80px;
  background-color: rgba(var(--v-theme-surface), 0.98);
  padding-top: 4px;
  padding-bottom: 4px;
  margin-bottom: 8px;
  z-index: 10;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  margin-left: -24px; /* Adjust to counteract v-card-text padding */
  margin-right: -24px; /* Adjust to counteract v-card-text padding */
  padding-left: 24px;
  padding-right: 24px;
}

/* MD搜索高亮样式 - 紧凑悬浮模式 */
.md-search-bar {
  position: sticky;
  top: 0;
  z-index: 1000;
  background: rgba(248, 249, 250, 0.95);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.md-search-toolbar {
  position: sticky;
  top: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  background: rgba(248, 249, 250, 0.95);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border: 1px solid #dee2e6;
  border-radius: 3px;
  margin-bottom: 8px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.md-search-input {
  flex: 1;
  padding: 4px 8px;
  border: 1px solid #ced4da;
  border-radius: 2px;
  font-size: 12px;
  line-height: 1.2;
}

.md-search-input:focus {
  outline: none;
  border-color: #80bdff;
  box-shadow: 0 0 0 0.15rem rgba(0, 123, 255, 0.2);
}

.md-search-results {
  font-size: 10px;
  color: #6c757d;
  white-space: nowrap;
  min-width: 60px;
  text-align: center;
}

.md-search-nav {
  display: flex;
  gap: 2px;
}

.md-search-btn {
  padding: 3px 6px;
  border: 1px solid #ced4da;
  background: white;
  border-radius: 2px;
  cursor: pointer;
  font-size: 10px;
  line-height: 1.2;
  transition: all 0.2s;
  min-width: 24px;
}

.md-search-btn:hover:not(:disabled) {
  background: #e9ecef;
  border-color: #adb5bd;
}

.md-search-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* 搜索高亮样式 */
:deep(.md-search-highlight) {
  background-color: #fff3cd;
  padding: 1px 2px;
  border-radius: 2px;
  border: 1px solid #ffeaa7;
}

:deep(.md-search-current) {
  background-color: #ff6b6b;
  color: white;
  padding: 1px 2px;
  border-radius: 2px;
  border: 1px solid #e55656;
  box-shadow: 0 0 3px rgba(255, 107, 107, 0.5);
}

/* 暗色模式适配 */
.v-theme--dark .md-search-bar {
  background: rgba(30, 30, 30, 0.95);
  border-bottom-color: rgba(255, 255, 255, 0.1);
}

.v-theme--dark .md-search-toolbar {
  background: rgba(30, 30, 30, 0.95);
  border-color: rgba(255, 255, 255, 0.1);
}

.v-theme--dark .md-search-input {
  background: rgba(40, 40, 40, 0.8);
  border-color: rgba(255, 255, 255, 0.2);
  color: #fff;
}

.v-theme--dark .md-search-input:focus {
  border-color: #4dabf7;
  box-shadow: 0 0 0 0.15rem rgba(77, 171, 247, 0.2);
}

.v-theme--dark .md-search-btn {
  background: rgba(40, 40, 40, 0.8);
  border-color: rgba(255, 255, 255, 0.2);
  color: #fff;
}

.v-theme--dark .md-search-btn:hover:not(:disabled) {
  background: rgba(60, 60, 60, 0.8);
  border-color: rgba(255, 255, 255, 0.3);
}

.v-theme--dark .md-search-results {
  color: #adb5bd;
}

/* 响应式设计 */
@media (max-width: 768px) {
  .md-search-toolbar {
    flex-direction: column;
    gap: 6px;
    padding: 4px 6px;
  }

  .md-search-nav {
    justify-content: center;
  }

  .md-search-input {
    font-size: 11px;
  }

  .md-search-btn {
    font-size: 9px;
    padding: 2px 4px;
  }

  .md-search-results {
    font-size: 9px;
  }
}
</style>
