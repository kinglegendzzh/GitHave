<template>
  <v-container v-if="resourceSessionId" class="paperclip-managed-files" fluid>
    <div class="paperclip-managed-files__header">
      <strong>Workspace files</strong>
      <span>Read only</span>
    </div>
    <v-alert v-if="managedError" type="error" density="compact">{{ managedError }}</v-alert>
    <div class="paperclip-managed-files__body">
      <div class="paperclip-managed-files__list">
        <button
          v-for="managedEntry in managedEntries"
          :key="managedEntry.fileEntryId"
          type="button"
          class="paperclip-managed-files__entry"
          @click="managedEntry.kind === 'directory'
            ? loadManagedEntries(managedEntry.fileEntryId)
            : readManagedFile(managedEntry)"
        >
          <span>{{ managedEntry.displayName }}</span>
          <span>{{ managedEntry.displayRelativeName }}</span>
          <span>{{ managedEntry.mimeType }}</span>
          <span>{{ managedEntry.size }}</span>
        </button>
        <v-btn
          v-if="managedNextCursor"
          variant="text"
          @click="loadManagedEntries(managedParentFileEntryId, managedNextCursor, true)"
        >
          Load more
        </v-btn>
      </div>
      <pre v-if="managedFileContent" class="paperclip-managed-files__preview">{{ managedFileContent }}</pre>
    </div>
  </v-container>
  <v-container v-else fluid class="file-browser-container pa-0 ma-0"
    :class="{ 'art-code-surface': isArtStyle }"
    style="height: 100vh"
  >
    <!-- 当 loading 为 true 时显示加载动画，反之显示主体页面 -->
    <v-row v-if="loading" align="center" justify="center" class="ma-0" style="height: 100vh">
      <v-col cols="12" class="text-center pa-0" style="display: block">
        <v-progress-circular indeterminate color="primary" size="70" />
      </v-col>
    </v-row>

    <div v-else class="file-browser-layout">
      <!-- 主内容区 -->
      <div class="toolbar-container">
        <v-toolbar density="compact" height="48" class="pa-0 pl-1 pr-1">
          <div v-if="isArtStyle && newRootPath" class="reader-location">
            <v-icon icon="mdi-file-code-outline" size="18" />
            <span>{{ selectedFileName || readingRepo?.name || $t('layout.menu.finder') }}</span>
            <button v-if="isCodeFile && selectedFileName && readerLine" type="button"
              :title="$t('quickStart.workspace.jump')" @click="goToReaderLine">
              {{ $t('quickStart.workspace.line', {line: readerLine}) }}
            </button>
          </div>
          <v-spacer />
          <button
            v-if="isArtStyle && desk && readingRepo"
            class="reader-plan"
            type="button"
            :title="$t('agent.workflow.plan.reuse.readerHint')"
            @click="openPlanFromEditor"
          >
            <v-icon icon="mdi-vector-polyline" size="16" />
            {{ $t(desk.hasPlan ? 'quickStart.workspace.agent' : 'quickStart.workspace.plan') }}
          </button>

          <!-- 右侧操作区 -->
          <div class="toolbar-right d-flex align-center pr-2">

            <v-btn v-if="isArtStyle && newRootPath" icon size="small"
              :aria-pressed="readingFocus" :title="$t(readingFocus ? 'quickStart.workspace.unfocus' : 'quickStart.workspace.focus')"
              :aria-label="$t(readingFocus ? 'quickStart.workspace.unfocus' : 'quickStart.workspace.focus')"
              @click="readingFocus = !readingFocus">
              <v-icon size="small" :icon="readingFocus ? 'mdi-fullscreen-exit' : 'mdi-fullscreen'" />
            </v-btn>
            <!-- 侧边栏控制按钮 -->
            <v-tooltip bottom>
              <template #activator="{ props }">
                <v-btn
                  icon
                  size="small"
                  class="pa-1 ma-0 mr-1"
                  v-bind="props"
                  :aria-label="$t(showLeftPanel ? 'fileBrowser.tooltips.hideTree' : 'fileBrowser.tooltips.showTree')"
                  @click="toggleLeftPanel"
                >
                  <v-icon size="small" :class="{ 'icon-disabled': !showLeftPanel }"
                    >mdi-dock-left</v-icon
                  >
                </v-btn>
              </template>
              <span>{{ showLeftPanel ? $t('fileBrowser.tooltips.hideTree') : $t('fileBrowser.tooltips.showTree') }}</span>
            </v-tooltip>

            <v-tooltip bottom>
              <template #activator="{ props }">
                <v-btn
                  icon
                  size="small"
                  class="pa-1 ma-0 mr-2"
                  v-bind="props"
                  :aria-label="$t(showRightPanel ? 'fileBrowser.tooltips.hideIndex' : 'fileBrowser.tooltips.showIndex')"
                  @click="toggleRightPanel"
                >
                  <v-icon size="small" :class="{ 'icon-disabled': !showRightPanel }"
                    >mdi-dock-right</v-icon
                  >
                </v-btn>
              </template>
              <span>{{ showRightPanel ? $t('fileBrowser.tooltips.hideIndex') : $t('fileBrowser.tooltips.showIndex') }}</span>
            </v-tooltip>

            <!-- v2.8: 移除手动主题切换按钮，编辑器主题由 OS prefers-color-scheme 自动驱动 -->


            <v-tooltip bottom>
              <template #activator="{ props }">
                <v-btn icon size="small" class="pa-1 ma-0" v-bind="props" @click="pull()">
                  <v-icon size="small">mdi-git</v-icon>
                </v-btn>
              </template>
              <span>{{ $t('fileBrowser.tooltips.updateCode') }}</span>
            </v-tooltip>

            <v-tooltip bottom>
              <template #activator="{ props }">
                <v-btn
                  icon
                  size="small"
                  class="pa-1 ma-0"
                  v-bind="props"
                  @click="openOutside(breadcrumbs, true)"
                >
                  <v-icon size="small">mdi-folder-eye</v-icon>
                </v-btn>
              </template>
              <span>{{ $t('fileBrowser.tooltips.openFromFolder') }}</span>
            </v-tooltip>

            <v-tooltip bottom>
              <template #activator="{ props }">
                <v-btn
                  icon
                  size="small"
                  class="pa-1 ma-0"
                  v-bind="props"
                  @click="openOutside(breadcrumbs, false)"
                >
                  <v-icon size="small">mdi-file-search-outline</v-icon>
                </v-btn>
              </template>
              <span>{{ $t('fileBrowser.tooltips.openFromApp') }}</span>
            </v-tooltip>

            <!-- 在右上角加一个重新打开一个新项目的按钮（要比其他按钮图标醒目一些） -->
            <v-tooltip bottom>
              <template #activator="{ props }">
                <v-btn
                  color="primary"
                  variant="outlined"
                  size="small"
                  class="ml-3 font-weight-bold"
                  v-bind="props"
                  @click="showWorkspaceDialog = true"
                >
                  <v-icon start size="small">mdi-folder-sync</v-icon>
                  {{ $t('fileBrowser.tooltips.openNewProjectBtn') }}
                </v-btn>
              </template>
              <span>{{ $t('fileBrowser.tooltips.openNewProjectTip') }}</span>
            </v-tooltip>
          </div>
        </v-toolbar>
      </div>

      <div class="content-container">
        <!-- 欢迎/空白界面 (Pre-allocated placeholder for empty state) -->
        <div v-if="!newRootPath" class="welcome-screen">
          <div class="welcome-content">
            <WorkspaceIllustration v-if="isArtStyle" class="reader-welcome" />
            <div v-else class="welcome-logo">
              <img src="../assets/banner_v3_low.png" style="height: 64px; width: auto; object-fit: contain;" class="mb-4" alt="GitHave Logo" />
            </div>
            <h1 class="welcome-title">GitHave</h1>
            
            <div class="welcome-actions">
              <v-btn color="primary" block size="large" class="mb-3 empty-btn-primary" @click="showWorkspaceDialog = true">
                <v-icon start>mdi-folder-outline</v-icon>
                {{ $t('fileBrowser.welcome.openWorkspace') }}
              </v-btn>
            </div>

            <div class="welcome-workspaces mt-5" v-if="pathSuggestions.length > 0">
              <h3 class="workspaces-title mb-3">{{ $t('fileBrowser.welcome.recentWorkspaces') }}</h3>
              <div class="workspace-list">
                <button type="button"
                  v-for="proj in pathSuggestions.slice(0, 5)"
                  :key="proj.id"
                  class="workspace-item"
                  :disabled="!proj.value"
                  @click="newRootPath = proj.value"
                >
                  <span class="workspace-name">{{ proj.title || proj.name }}</span>
                  <span class="workspace-path">{{ proj.branch || proj.name }}</span>
                </button>
              </div>
              <div v-if="pathSuggestions.length > 5" class="text-center mt-3">
                <a href="#" class="show-more-link" @click.prevent="showWorkspaceDialog = true">{{ $t('fileBrowser.welcome.more') }}</a>
              </div>
            </div>
          </div>
        </div>

        <template v-else>
        <!-- 左侧目录树 -->
        <div
          v-show="showLeftPanel && !readingFocus"
          class="file-tree-panel"
          :style="{ width: leftPanelWidth + 'px' }"
        >
          <div outlined class="pa-1 file-tree-card">
            <v-divider></v-divider>
            <div ref="searchBox" class="file-tree-search-container pa-2">
              <el-input
                v-model="searchQuery"
                :placeholder="$t('fileBrowser.tree.searchPlaceholder')"
                clearable
                :prefix-icon="Search"
                class="mb-2"
                @input="filterTree"
              />
              <!-- 搜索进度显示 -->
              <div v-if="searchConfig.isSearching" class="search-progress-container">
                <div class="search-progress-bar">
                  <div
                    class="search-progress-fill"
                    :style="{ width: searchConfig.searchProgress + '%' }"
                  ></div>
                </div>
                <span class="search-progress-text">
                  {{ $t('fileBrowser.tree.searchProgress', { percent: Math.round(searchConfig.searchProgress) }) }}
                </span>
              </div>

              <!-- 添加路径导航输入框 -->
              <!-- <div class="path-navigation mt-2">
                <v-text-field
                  v-model="pathInput"
                  placeholder="输入路径..."
                  clearable
                  class="mb-1"
                  density="compact"
                  hide-details
                  append-inner-icon="mdi-crosshairs-gps"
                  @click:append-inner="expandToInputPath(pathInput)"
                ></v-text-field>
              </div> -->
            </div>
            <el-tree
              :key="treeKey"
              ref="treeRef"
              style="height: 78vh; overflow-y: auto"
              :data="filteredTreeData"
              :props="{
                label: 'name',
                children: 'children',
                isLeaf: (data) => !data.isDirectory
              }"
              :expand-on-click-node="false"
              :default-expanded-keys="openNodes"
              node-key="path"
              :empty-text="searchQuery ? $t('fileBrowser.tree.noMatch') : $t('fileBrowser.tree.empty')"
              @node-click="handleNodeClick"
              @node-expand="handleNodeExpand"
              @node-collapse="handleNodeCollapse"
              @node-contextmenu="handleNodeContextMenu"
            >
              <template #default="{ data }">
                <div
                  class="custom-tree-node"
                  :class="{ 'search-result-folder': data.isDirectory && data.hasSearchResults }"
                  @mouseenter="debouncedHoverHandler(data.path, $event)"
                  @mouseleave="hideHoverTooltip"
                  @click="handleSearchResultClick(data, $event)"
                >
                  <el-icon class="mr-1">
                    <Folder v-if="data.isDirectory" />
                    <Document v-else />
                  </el-icon>
                  <span class="node-label">{{ data.name }}</span>
                  <span v-if="data.isDirectory && data.hasSearchResults" class="search-expand-hint">
                    <el-icon class="ml-1" size="12">
                      <ArrowRight />
                    </el-icon>
                  </span>
                </div>
              </template>
            </el-tree>
          </div>
        </div>
        <!-- 左侧拖拽分隔条 -->
        <div
          v-show="showLeftPanel && !readingFocus"
          class="resizer resizer-left"
          @mousedown="startResizing('left', $event)"
        ></div>

        <!-- 右侧文件预览和标签 -->
        <div class="file-content-panel">
          <div class="flex-shrink-0">
            <div class="tabs-container" style="flex-shrink: 0; overflow: hidden; max-width: 75%">
              <v-tabs
                v-if="tabs.length"
                v-model="activeTab"
                density="compact"
                height="32"
                scrollable
                show-arrows
                :slider-color="'primary'"
                class="tabs-wrapper"
              >
                <v-tab
                  v-for="(tab, index) in tabs"
                  :key="tab.path"
                  :value="index"
                  class="text-caption tab-item"
                  @click="selectTab(tab)"
                  @contextmenu="(e) => handleTabContextMenu(e, tab, index)"
                >
                  <span class="tab-text">{{ tab.name }}</span>
                  <v-btn
                    size="x-small"
                    variant="text"
                    class="tab-close-btn"
                    :title="`关闭 ${tab.name} (Ctrl+W)`"
                    @click.stop="removeTab(index)"
                  >
                    <v-icon size="12">mdi-close</v-icon>
                  </v-btn>
                </v-tab>
              </v-tabs>
            </div>
            <!-- 面包屑导航 -->
            <div class="breadcrumb-container">
              <v-breadcrumbs :items="breadcrumbs" class="pa-0" density="compact">
                <template #item="{ item }">
                  <v-breadcrumbs-item
                    :title="item.text"
                    class="text-caption"
                    @click="navigateTo(item.path)"
                  >
                    {{ item.text }}
                  </v-breadcrumbs-item>
                </template>
              </v-breadcrumbs>
            </div>
          </div>
          <v-divider></v-divider>

          <!-- 主要预览区域 -->
          <div class="d-flex flex-grow-1" style="height: 100%">
            <!-- 文件内容预览区域 -->
            <v-card
              tonal
              class="flex-grow-1 pa-0 main-preview"
              style="height: 100%; overflow-y: auto; min-width: 0"
            >
              <v-card-text class="pt-1 h-100 pb-2 mb-2">
                <div v-if="selectedFileName" class="preview-content">
                  <!-- 文件操作按钮 -->
                  <!-- 快速代码查找和函数操作按钮 -->
                  <div class="d-flex justify-space-between align-center mb-2">
                    <!-- 原有的函数操作按钮 -->
                    <div style="display: flex; gap: 8px">
                      <!-- Markdown 模式切换按钮 -->
                      <a-button
                        v-if="isMarkdown(selectedFileName)"
                        size="small"
                        type="text"
                        @click="markdownMode = markdownMode === 'preview' ? 'edit' : 'preview'"
                      >
                        <template #icon>
                          <file-text-outlined v-if="markdownMode === 'edit'" />
                          <edit-outlined v-else />
                        </template>
                        {{ markdownMode === 'preview' ? '进入编辑模式' : '进入预览模式' }}
                      </a-button>

                      <a-button
                        v-if="isCodeFile && codeIndex && codeIndex.functions"
                        size="small"
                        type="link"
                      >
                        <template #icon>
                          <function-outlined />
                        </template>
                        {{ codeIndex.total_function_count }} 个索引
                      </a-button>
                      <!-- 文件锁按钮 -->
                      <a-button
                        v-if="isCodeFile || isMarkdown(selectedFileName)"
                        size="small"
                        :danger="fileEditLocked"
                        @click="toggleFileLock"
                      >
                        <template #icon>
                          <lock-outlined v-if="fileEditLocked" />
                          <unlock-outlined v-else />
                        </template>
                        {{ fileEditLocked ? '只读模式' : '编辑模式' }}
                      </a-button>
                      <!-- 时间线按钮 -->
                      <a-button
                        v-if="(isCodeFile || isMarkdown(selectedFileName)) && !fileEditLocked"
                        size="small"
                        type="text"
                        @click="toggleTimeline"
                      >
                        <template #icon>
                          <history-outlined />
                        </template>
                        时间线
                      </a-button>
                      <!-- <a-button size="small" variant="outlined" ghost @click="openInIDE">
                        从IDE编辑
                      </a-button> -->

                      <!-- 编辑操作按钮组 -->
                      <template v-if="(isCodeFile || isMarkdown(selectedFileName)) && !fileEditLocked">
                        <a-divider type="vertical" />

                        <!-- 保存按钮 -->
                        <a-button
                          size="small"
                          :danger="hasUnsavedChanges"
                          :type="hasUnsavedChanges ? 'dashed' : 'default'"
                          :loading="isAutoSaving"
                          :title="'保存文件 (Ctrl+S)'"
                          @click="saveCurrentFile"
                        >
                          <template #icon>
                            <save-outlined />
                          </template>
                          {{ isAutoSaving ? '保存中...' : hasUnsavedChanges ? '保存*' : '保存' }}
                        </a-button>
                      </template>
                    </div>
                  </div>

                  <!-- PDF 预览 -->
                  <div v-if="isPDF(selectedFileName)">
                    <iframe
                      :src="getPDFUrl()"
                      style="width: 100%; height: 100%"
                      frameborder="0"
                    ></iframe>
                  </div>
                  <!-- DOCX 预览 -->
                  <div v-else-if="isDocx(selectedFileName)">
                    <div v-if="renderedDocx" v-html="renderedDocx"></div>
                    <div v-else>加载 DOCX 中...</div>
                  </div>
                  <!-- XLSX 预览 -->
                  <div v-else-if="isXlsx(selectedFileName)">
                    <div v-if="renderedXlsx" v-html="renderedXlsx"></div>
                    <div v-else>加载 XLSX 中...</div>
                  </div>
                  <!-- Markdown 预览 -->
                  <div
                    v-else-if="isMarkdown(selectedFileName) && markdownMode === 'preview'"
                    class="markdown-content pt-0 mt-0"
                    @click="handleLinkClick"
                    v-html="renderMarkdown(fileContent)"
                  ></div>
                  <!-- 代码文件预览或 Markdown 编辑模式 -->
                  <!-- <div v-else-if="isCodeFile" class="monaco-container"> -->
                  <div v-else class="monaco-container">
                    <MonacoEditor
                      v-model:value="fileContent"
                      :language="getFileLanguage(selectedFileName)"
                      :theme="currentTheme"
                      :options="monacoOptions"
                      @editorDidMount="onEditorMounted"
                    />
                  </div>
                  <!-- 其他文本文件预览 -->
                  <!-- <pre v-else>{{ fileContent }}</pre> -->
                </div>
                <div v-else-if="isArtStyle" class="reader-empty">
                  <v-icon icon="mdi-file-code-outline" size="32" />
                  <strong>{{ readingRepo?.name || $t('layout.menu.finder') }}</strong>
                  <button type="button" @click="focusTreeSearch">
                    <v-icon icon="mdi-magnify" size="17" />{{ $t('quickStart.workspace.findFile') }}
                  </button>
                </div>
              </v-card-text>
            </v-card>

            <!-- 右侧拖拽分隔条（在主预览与索引侧之间） -->
            <div
              v-if="
                !readingFocus && showRightPanel &&
                isCodeFile &&
                codeIndex &&
                Object.keys(codeIndex.functions || {}).length > 0
              "
              class="resizer resizer-right"
              @mousedown="startResizing('right', $event)"
            ></div>

            <!-- 代码索引侧边栏 -->
            <v-card
              v-if="
                (!readingFocus && showRightPanel &&
                  isCodeFile &&
                  codeIndex &&
                  Object.keys(codeIndex.functions || {}).length > 0) ||
                showTimeline
              "
              class="mt-1 mb-1 code-index-sidebar"
              :style="{ width: rightPanelWidth + 'px', maxWidth: rightPanelWidth + 'px' }"
            >
              <!-- 时间线面板 -->
              <div v-if="showTimeline" class="timeline-panel">
                <div class="timeline-header">
                  <div class="timeline-title">
                    <history-outlined class="timeline-title-icon" />
                    文件历史
                  </div>
                  <a-button size="small" type="text" @click="showTimeline = false">
                    <template #icon>
                      <close-outlined />
                    </template>
                  </a-button>
                </div>

                <!-- 历史统计信息 -->
                <div
                  v-if="historyStats"
                  class="timeline-stats"
                >
                  <div class="timeline-stats-text">
                    <strong>历史统计:</strong> 总计 {{ historyStats.totalVersions }} 个版本
                    <span v-if="historyStats.totalVersions > 0">
                      | 平均大小: {{ formatFileSize(historyStats.averageSize) }}
                    </span>
                  </div>
                </div>

                <!-- 历史版本列表 -->
                <div class="timeline-list">
                  <a-list v-if="fileHistory.length > 0" size="small">
                    <a-list-item
                      v-for="(item, index) in fileHistory"
                      :key="item.id"
                      :class="{ 'ant-list-item-selected': index === currentHistoryIndex }"
                      class="timeline-list-item"
                      @click="viewHistoryVersion(index)"
                    >
                      <a-list-item-meta>
                        <template #avatar>
                          <file-text-outlined v-if="item.isCurrent" class="timeline-icon-current" />
                          <history-outlined v-else class="timeline-icon-history" />
                        </template>
                        <template #title>
                          <span class="timeline-item-title">{{ item.description }}</span>
                        </template>
                        <template #description>
                          <div class="timeline-item-desc">
                            {{ new Date(item.timestamp).toLocaleString() }}
                            <a-tag size="small" class="timeline-size-tag">
                              {{ formatFileSize(item.size) }}
                            </a-tag>
                          </div>
                        </template>
                      </a-list-item-meta>

                      <template #actions>
                        <div v-if="!item.isCurrent" class="timeline-actions-row">
                          <a-tooltip title="恢复到此版本">
                            <a-button
                              size="small"
                              type="text"
                              @click.stop="restoreToHistoryVersion(index)"
                            >
                              <template #icon>
                                <redo-outlined />
                              </template>
                            </a-button>
                          </a-tooltip>
                          <a-tooltip title="删除此版本">
                            <a-button
                              size="small"
                              type="text"
                              danger
                              @click.stop="deleteHistoryVersion(index)"
                            >
                              <template #icon>
                                <delete-outlined />
                              </template>
                            </a-button>
                          </a-tooltip>
                        </div>
                      </template>
                    </a-list-item>
                  </a-list>

                  <div v-else class="timeline-empty">
                    <history-outlined class="timeline-empty-icon" />
                    <p class="timeline-empty-text">暂无历史记录</p>
                  </div>
                </div>

                <!-- 操作按钮 -->
                <div class="timeline-footer-actions">
                  <a-button size="small" type="primary" @click="restoreCurrentVersion">
                    <template #icon>
                      <file-text-outlined />
                    </template>
                    当前版本
                  </a-button>
                </div>

                <a-divider class="timeline-divider" />
              </div>

              <!-- ═══ Intelligence Dashboard ═══ -->
              <div
                v-if="codeIndex && Object.keys(codeIndex.functions || {}).length > 0"
                class="fb-dashboard"
              >
                <!-- Dashboard Header: stats bar -->
                <div class="fb-dash-header">
                  <div class="fb-dash-stats">
                    <span class="fb-dash-stat">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                      {{ getDashboardStats(codeIndex.functions).total }} 个函数
                    </span>
                    <span class="fb-dash-stat">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>
                      复杂度 {{ getDashboardStats(codeIndex.functions).avgComplexity }}
                    </span>
                  </div>
                </div>

                <!-- AI Description Area -->
                <div v-if="currentFileAiDescription" class="fb-ai-desc">
                  <div class="fb-ai-desc-header" @click="toggleAiDescription">
                    <span class="fb-ai-desc-label">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                      AI 分析
                    </span>
                    <span class="fb-ai-desc-toggle">{{ aiDescriptionExpanded ? '▾' : '▸' }}</span>
                  </div>
                  <div
                    ref="aiDescriptionRef"
                    class="fb-ai-desc-body ai-description-content markdown-content"
                    :class="{ 'fb-ai-desc-collapsed': !aiDescriptionExpanded && isAiDescriptionOverflow }"
                    v-html="renderMarkdown(
                      aiDescriptionExpanded
                        ? currentFileAiDescription
                        : currentFileAiDescription.substring(0, aiDescriptionMaxLength) + '...'
                    )"
                  ></div>
                </div>

                <!-- Search Box -->
                <div class="fb-dash-search">
                  <svg class="fb-dash-search-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                  <input
                    v-model="codeStructureSearch"
                    type="text"
                    class="fb-dash-search-input"
                    placeholder="搜索函数..."
                  />
                  <svg
                    v-if="codeStructureSearch"
                    class="fb-dash-search-clear"
                    width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
                    @click="codeStructureSearch = ''"
                  ><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
                </div>

                <div class="fb-dash-divider"></div>

                <!-- Function List: Compact Rows with Progressive Disclosure -->
                <div v-for="(functions, filePath) in codeIndex.functions" :key="filePath" class="fb-fn-group">
                  <div class="fb-fn-group-header">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
                    {{ filePath }}
                  </div>

                  <div
                    v-for="functionItem in filterFunctions(functions)"
                    :key="`${filePath}-${functionItem.name}`"
                    class="fb-fn-row"
                    :class="{
                      'fb-fn-row--hover': hoveredFunction === functionItem.name,
                      'fb-fn-row--expanded': expandedFunctions.has(`${filePath}-${functionItem.name}`)
                    }"
                    @click="handleFunctionSelect(functionItem)"
                    @mouseenter="
                      hoveredFunction = functionItem.name;
                      hoveredFilePath = filePath;
                      handleFunctionMouseEnter($event, functionItem, filePath)
                    "
                    @mouseleave="
                      hoveredFunction = null;
                      hoveredFilePath = null;
                      handleFunctionMouseLeave()
                    "
                  >
                    <!-- Compact row: chevron to expand details; click on row navigates -->
                    <div class="fb-fn-row-main">
                      <span class="fb-fn-expand-btn" @click.stop="toggleFunctionExpand(`${filePath}-${functionItem.name}`)">
                        {{ expandedFunctions.has(`${filePath}-${functionItem.name}`) ? '▾' : '▸' }}
                      </span>
                      <svg class="fb-fn-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                      <span class="fb-fn-name">{{ functionItem.name }}</span>
                      <span class="fb-fn-line">L{{ functionItem.start_line }}-{{ functionItem.end_line }}</span>
                      <!-- Complexity Heatmap Bar -->
                      <span class="fb-fn-heatbar" :title="'复杂度: ' + (functionItem.complexity || 0)">
                        <span
                          class="fb-fn-heatbar-fill"
                          :class="'fb-fn-heatbar--' + getComplexityLevel(functionItem.complexity)"
                          :style="{ width: getComplexityPercent(functionItem.complexity) + '%' }"
                        ></span>
                      </span>
                    </div>

                    <!-- Expanded Detail Panel (Progressive Disclosure) -->
                    <div
                      v-if="expandedFunctions.has(`${filePath}-${functionItem.name}`)"
                      class="fb-fn-detail"
                    >
                      <!-- Description -->
                      <div v-if="functionItem.description" class="fb-fn-detail-desc">
                        <template v-if="getParsedDescription(functionItem.description).description">
                          {{ getParsedDescription(functionItem.description).description }}
                        </template>
                      </div>

                      <!-- Process steps -->
                      <div
                        v-if="getParsedDescription(functionItem.description || '').process && getParsedDescription(functionItem.description || '').process.length > 0"
                        class="fb-fn-detail-process"
                      >
                        <div
                          v-for="(step, stepIdx) in getParsedDescription(functionItem.description).process"
                          :key="stepIdx"
                          class="fb-fn-detail-step"
                        >
                          <span class="fb-fn-detail-step-num">{{ stepIdx + 1 }}</span>
                          <span>{{ step }}</span>
                        </div>
                      </div>

                      <!-- Metrics row -->
                      <div class="fb-fn-detail-metrics">
                        <span v-if="functionItem.complexity != null" class="fb-fn-metric">
                          <span class="fb-fn-metric-label">复杂度</span>
                          <span class="fb-fn-metric-val" :class="'fb-fn-metric--' + getComplexityLevel(functionItem.complexity)">{{ functionItem.complexity }}</span>
                        </span>
                        <span v-if="functionItem.depth != null" class="fb-fn-metric">
                          <span class="fb-fn-metric-label">深度</span>
                          <span class="fb-fn-metric-val">{{ functionItem.depth }}</span>
                        </span>
                        <span v-if="functionItem.fan_in != null" class="fb-fn-metric">
                          <span class="fb-fn-metric-label">扇入</span>
                          <span class="fb-fn-metric-val">{{ functionItem.fan_in }}</span>
                        </span>
                        <span v-if="functionItem.fan_out != null" class="fb-fn-metric">
                          <span class="fb-fn-metric-label">扇出</span>
                          <span class="fb-fn-metric-val">{{ functionItem.fan_out }}</span>
                        </span>
                      </div>

                      <!-- Package -->
                      <div v-if="functionItem.package" class="fb-fn-detail-pkg">
                        {{ functionItem.package }}
                      </div>
                    </div>
                  </div>

                  <div v-if="Object.keys(codeIndex.functions).length > 1" class="fb-dash-divider"></div>
                </div>
              </div>
            </v-card>
          </div>
        </div>
        </template>
      </div>

      <!-- 工作区弹窗 -->
      <v-dialog v-model="showWorkspaceDialog" max-width="600" persistent>
        <v-card class="pa-2">
          <v-card-title class="d-flex align-center pb-2">
            选择仓库
            <v-spacer></v-spacer>
            <v-btn icon="mdi-close" variant="text" size="small" @click="showWorkspaceDialog = false"></v-btn>
          </v-card-title>
          <v-card-text class="pa-2 pt-0">
            <v-text-field
              v-model="workspaceSearchQuery"
              placeholder="搜索所有仓库..."
              prepend-inner-icon="mdi-magnify"
              density="compact"
              variant="outlined"
              hide-details
              autofocus
              class="mb-3"
              clearable
            ></v-text-field>
            <v-list density="compact" class="workspace-dialog-list bg-transparent" max-height="350" style="overflow-y: auto;">
              <div v-if="filteredWorkspaces.length === 0" class="text-center pa-4 text-medium-emphasis">
                未找到匹配结果
              </div>
              <v-list-item
                v-for="proj in filteredWorkspaces"
                :key="proj.id"
                class="workspace-item mb-2 rounded"
                @click="
                  newRootPath = proj.value;
                  onPathSelectionChanged(proj.value);
                  showWorkspaceDialog = false;
                "
              >
                <div class="workspace-name">{{ proj.title || proj.name }}</div>
                <div class="workspace-path">{{ proj.value }}</div>
              </v-list-item>
            </v-list>
          </v-card-text>
        </v-card>
      </v-dialog>

      <!-- 悬停提示气泡 -->
      <div
        v-if="hoverTooltip.show"
        class="hover-tooltip"
        :style="{
          position: 'fixed',
          left: hoverTooltip.x + 'px',
          top: hoverTooltip.y + 'px',
          zIndex: 9999,
          pointerEvents: 'none'
        }"
      >
        <v-card variant="elevated" class="pa-3 hover-tooltip-card" style="max-width: 500px">
          <div v-if="hoverTooltip.loading" class="d-flex align-center">
            <v-progress-circular indeterminate size="16" class="mr-2"></v-progress-circular>
            <span class="text-caption">{{ hoverTooltip.content }}</span>
          </div>
          <div v-else class="text-caption hover-tooltip-content" style="line-height: 1.4">
            <div v-html="renderMarkdown(hoverTooltip.content)"></div>
          </div>
        </v-card>
      </div>

      <v-snackbar v-model="snackbar.show" :color="snackbar.color" :timeout="3000" class="ma-0">
        {{ snackbar.message }}
      </v-snackbar>
    </div>
    <!-- 进度条弹窗 -->
    <v-dialog v-model="progressDialog" persistent max-width="400">
      <v-card class="pa-2">
        <v-card-title class="text-center pa-1">{{ progressTitle }}</v-card-title>
        <v-card-text class="pa-2">
          <v-progress-linear
            :model-value="progress"
            color="primary"
            height="25"
            striped
            class="mb-1"
          >
            <template #default="{ value }">
              <strong>{{ Math.ceil(value) }}%</strong>
            </template>
          </v-progress-linear>
          <div class="text-center mt-1">{{ progressMessage }}</div>
        </v-card-text>
      </v-card>
    </v-dialog>

    <!-- 索引进度对话框（SpaceLens 同款） -->
    <v-dialog v-model="indexProgressVisible" persistent max-width="500">
      <v-card>
        <v-card-title class="text-h6"> 正在构建索引 </v-card-title>
        <v-card-text>
          <div class="mb-4">
            <v-progress-circular indeterminate color="primary"></v-progress-circular>
            <p>正在为项目构建索引，这可能需要一些时间...</p>
            <p v-if="indexProgressData.estimatedTime">
              预计还剩：{{ indexProgressData.estimatedTime }}
            </p>
          </div>

          <v-progress-linear
            :model-value="indexProgressData.progress"
            color="primary"
            height="8"
            rounded
          ></v-progress-linear>

          <div class="mt-2 text-center">
            <small>{{ indexProgressData.progress }}% 完成</small>
          </div>

          <div v-if="indexProgressData.currentFile" class="mt-3">
            <small class="text-grey">当前处理：{{ indexProgressData.currentFile }}</small>
          </div>
          <div v-if="indexProgressData.remainingFiles" class="mt-3">
            <small class="text-grey"
              >剩余索引文件数：{{ indexProgressData.remainingFiles }} /
              {{ indexProgressData.totalFiles }}</small
            >
          </div>
          <div v-if="indexProgressData.totalFunctions" class="mt-3">
            <small class="text-grey"
              >已索引的函数量：<strong style="color: #1976d2">{{
                indexProgressData.totalFunctions
              }}</strong></small
            >
          </div>
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="grey" variant="text" @click="hideIndexProcess"> 隐藏并后台运行 </v-btn>
          <v-btn color="red" variant="text" @click="cancelIndexProcess"> 取消 </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 代码分析/流程图弹窗（SpaceLens 同款） -->
    <AnalysisReportModal
      v-model="analysisReportDrawerVisible"
      :repo-i-d="modalRepoID"
      :target-path="modalTargetPath"
      :scope-text="modalScopeText"
      :whole-code="wholeCode"
      :api="apiType"
      :count="count"
      :config="weightConfig"
    />

    <!-- 新建文件对话框 -->
    <v-dialog v-model="newFileDialog" max-width="400">
      <v-card>
        <v-card-title>新建文件</v-card-title>
        <v-card-text>
          <v-text-field
            v-model="newFileName"
            label="文件名"
            placeholder="例如: index.js"
            variant="outlined"
            autofocus
            @keyup.enter="confirmCreateFile"
          ></v-text-field>
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn @click="newFileDialog = false">取消</v-btn>
          <v-btn color="primary" :disabled="!newFileName.trim()" @click="confirmCreateFile"
            >创建</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 新建文件夹对话框 -->
    <v-dialog v-model="newFolderDialog" max-width="400">
      <v-card>
        <v-card-title>新建文件夹</v-card-title>
        <v-card-text>
          <v-text-field
            v-model="newFolderName"
            label="文件夹名"
            placeholder="例如: components"
            variant="outlined"
            autofocus
            @keyup.enter="confirmCreateFolder"
          ></v-text-field>
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn @click="newFolderDialog = false">取消</v-btn>
          <v-btn color="primary" :disabled="!newFolderName.trim()" @click="confirmCreateFolder"
            >创建</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 重命名对话框 -->
    <v-dialog v-model="renameDialog" max-width="400">
      <v-card>
        <v-card-title>重命名</v-card-title>
        <v-card-text>
          <v-text-field
            v-model="renameValue"
            label="新名称"
            variant="outlined"
            autofocus
            @keyup.enter="confirmRename"
          ></v-text-field>
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn @click="renameDialog = false">取消</v-btn>
          <v-btn color="primary" :disabled="!renameValue.trim()" @click="confirmRename"
            >重命名</v-btn
          >
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 右键菜单 -->
    <div
      v-if="contextMenu.show"
      class="context-menu"
      :style="{ left: contextMenu.x + 'px', top: contextMenu.y + 'px' }"
      @click.stop
    >
      <div v-for="item in contextMenu.items" :key="item.id" class="context-menu-item">
        <div
          v-if="!item.separator"
          class="context-menu-option"
          :class="{ disabled: item.disabled }"
          @click="handleContextMenuAction(item.action)"
        >
          <div class="context-menu-icon">
            <svg v-if="item.icon" :viewBox="item.icon.viewBox" class="menu-icon">
              <path :d="item.icon.path" />
            </svg>
          </div>
          <span class="context-menu-text">{{ item.label }}</span>
          <span v-if="item.shortcut" class="context-menu-shortcut">{{ item.shortcut }}</span>
        </div>
        <div v-else class="context-menu-separator"></div>
      </div>
    </div>

    <!-- 右键菜单背景遮罩 -->
    <div
      v-if="contextMenu.show"
      class="context-menu-overlay"
      @click="hideContextMenu"
      @contextmenu.prevent="hideContextMenu"
    ></div>
    <!-- 函数详情气泡浮窗 -->
    <div
      v-if="functionTooltip.show"
      class="function-tooltip"
      :style="{ left: functionTooltip.x + 'px', top: functionTooltip.y + 'px' }"
    >
      <v-card class="pa-3" style="max-width: 400px; box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15)">
        <div v-if="functionTooltip.loading" class="text-center">
          <v-progress-circular indeterminate size="24" class="mr-2"></v-progress-circular>
          <span class="text-caption">加载中...</span>
        </div>
        <div v-else-if="functionTooltip.data">
          <div class="d-flex align-center mb-2">
            <v-icon size="small" color="primary" class="mr-2">mdi-function-variant</v-icon>
            <span class="font-weight-bold text-primary">{{ functionTooltip.data.name }}</span>
            <v-chip
              v-if="functionTooltip.data.function_type"
              size="x-small"
              class="ml-2"
              color="info"
            >
              {{ functionTooltip.data.function_type }}
            </v-chip>
          </div>

          <div v-if="functionTooltip.data.package" class="text-caption text-success mb-1">
            <v-icon size="x-small" class="mr-1">mdi-package-variant</v-icon>
            {{ functionTooltip.data.package }}
          </div>

          <div class="text-caption text-medium-emphasis mb-1">
            <v-icon size="x-small" class="mr-1">mdi-file-code</v-icon>
            {{ functionTooltip.data.file }}
          </div>

          <div class="text-caption text-medium-emphasis mb-2">
            <v-icon size="x-small" class="mr-1">mdi-map-marker</v-icon>
            行 {{ functionTooltip.data.start_line }} - {{ functionTooltip.data.end_line }} ({{
              functionTooltip.data.lines
            }}
            行)
          </div>

          <div v-if="functionTooltip.data.description" class="text-caption mb-2">
            <strong>描述：</strong>{{ functionTooltip.data.description }}
          </div>

          <v-divider class="my-2"></v-divider>

          <div class="d-flex justify-space-between text-caption mb-1">
            <div><strong>复杂度：</strong>{{ functionTooltip.data.complexity || 'N/A' }}</div>
            <div><strong>深度：</strong>{{ functionTooltip.data.depth || 'N/A' }}</div>
          </div>

          <div class="d-flex justify-space-between text-caption mb-1">
            <div><strong>扇入：</strong>{{ functionTooltip.data.fan_in || 0 }}</div>
            <div><strong>扇出：</strong>{{ functionTooltip.data.fan_out || 0 }}</div>
          </div>

          <div class="text-caption mb-2">
            <strong>重要性评分：</strong>
            <v-chip
              size="x-small"
              :color="
                functionTooltip.data.score > 2
                  ? 'error'
                  : functionTooltip.data.score > 1
                    ? 'warning'
                    : 'success'
              "
            >
              {{ functionTooltip.data.score ? functionTooltip.data.score.toFixed(2) : 'N/A' }}
            </v-chip>
          </div>

          <div
            v-if="functionTooltip.data.imports && functionTooltip.data.imports.length > 0"
            class="mb-2"
          >
            <div class="text-caption font-weight-medium mb-1">
              <v-icon size="x-small" class="mr-1">mdi-import</v-icon>
              导入模块：
            </div>
            <div class="text-caption text-medium-emphasis">
              {{ functionTooltip.data.imports.slice(0, 3).join(', ') }}
              <span v-if="functionTooltip.data.imports.length > 3"
                >等{{ functionTooltip.data.imports.length }}个</span
              >
            </div>
          </div>

          <div
            v-if="functionTooltip.data.calls && functionTooltip.data.calls.length > 0"
            class="mt-2"
          >
            <div class="text-caption font-weight-medium mb-1">
              <v-icon size="x-small" class="mr-1">mdi-call-made</v-icon>
              调用函数：
            </div>
            <div class="text-caption text-medium-emphasis">
              {{ functionTooltip.data.calls.slice(0, 3).join(', ') }}
              <span v-if="functionTooltip.data.calls.length > 3"
                >等{{ functionTooltip.data.calls.length }}个</span
              >
            </div>
          </div>
        </div>
        <div v-else class="text-caption text-medium-emphasis">暂无详细信息</div>
      </v-card>
    </div>
  </v-container>
</template>

<script setup>
// 1) 导入 worker 构造器（路径视你的依赖版本和打包器语法而定）
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker.js?worker'
import JsonWorker from 'monaco-editor/esm/vs/language/json/json.worker.js?worker'
import TsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker.js?worker'

// 2) 注入到全局
window.MonacoEnvironment = {
  getWorker: (_moduleId, label) => {
    if (label === 'json') {
      return new JsonWorker()
    }
    if (label === 'typescript' || label === 'javascript') {
      return new TsWorker()
    }
    // 默认就是编辑器本身的 worker
    return new EditorWorker()
  }
}
import 'highlight.js/styles/default.css'
import { ref, computed, inject, onMounted, onUnmounted, onActivated, watch, nextTick, reactive } from 'vue'
import { workspaceKey } from './workspace/workspace.js'
import WorkspaceIllustration from './workspace/WorkspaceIllustration.vue'
import * as monacoApi from 'monaco-editor/esm/vs/editor/editor.api'
import { useStore } from 'vuex'
import { useRouter } from 'vue-router'
import { isFilePath } from '../service/file'
import mammoth from 'mammoth'
// 使用 window.electron.path 替代 path-browserify
import { ElInput, ElIcon } from 'element-plus'
import { Folder, Document, Search, ArrowRight } from '@element-plus/icons-vue'
// Ant Design Vue 图标
import {
  FunctionOutlined,
  LockOutlined,
  UnlockOutlined,
  HistoryOutlined,
  CloseOutlined,
  FileTextOutlined,
  RedoOutlined,
  DeleteOutlined,
  SaveOutlined,
  EditOutlined
} from '@ant-design/icons-vue'
import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js'
import MonacoEditor from 'monaco-editor-vue3'

import fileHistoryDB from '../utils/fileHistoryDB.js'
import * as XLSX from 'xlsx'
import { openWithReaderContext, readerPlanContext } from '../utils/readerPlanContext.js'
import { monacoBridge } from '../utils/monacoToolkit.js'
import {
  listRepos,
  pullRepo,
  checkIndexApi,
  listGraph,
  resetIndexApi,
  deleteIndexSomeApi,
  getFunctionInfo
} from '../service/api.js'
import AnalysisReportModal from '../components/ai/AnalysisReportModal.vue'
import { omit } from '../service/str'
import { useAppStyle } from '../theme/appStyle.js'
// router import removed as we're using IPC instead of direct routing
// Vuex store（假定已配置）
const store = useStore()
const { isArtStyle } = useAppStyle()
// computed 用于展现 snackbar 数据（减少不必要的更新）
const snackbar = computed(() => store.state.snackbar)

// AI 描述是否溢出（基于字符串长度）
const isAiDescriptionOverflow = computed(() => {
  if (!currentFileAiDescription.value) return false
  return currentFileAiDescription.value.length > aiDescriptionMaxLength
})

// v2.8: 主题跟随 OS prefers-color-scheme，不再手动切换
const isDarkTheme = ref(false)
const highlightTheme = ref('github')

// MonacoEditor 主题：监听系统 dark/light 自动切换
const _prefersDark = typeof window !== 'undefined'
  && window.matchMedia
  && window.matchMedia('(prefers-color-scheme: dark)')
const highlightThemeDark = ref(!isArtStyle.value && !!_prefersDark?.matches)
const currentTheme = ref(highlightThemeDark.value ? 'vs-dark' : 'vs-light')

const applyMonacoTheme = (dark) => {
  const effectiveDark = !isArtStyle.value && dark
  highlightThemeDark.value = effectiveDark
  currentTheme.value = effectiveDark ? 'vs-dark' : 'vs-light'
  monacoOptions.theme = currentTheme.value

  if (typeof monacoInstance !== 'undefined' && monacoInstance) {
    try {
      monacoInstance.updateOptions({ theme: currentTheme.value })
    } catch {
      // Monaco may still be mounting; the reactive option is already updated.
    }
  }

  try {
    monacoBridge?.updateOptions?.({ theme: currentTheme.value })
    monacoBridge?.ensureTheme?.(currentTheme.value)
  } catch {
    // The bridge is optional until Monaco has registered.
  }
}

// OS 主题切换 → 同步 Monaco
if (_prefersDark) {
  const onSchemeChange = (e) => {
    applyMonacoTheme(e.matches)
  }
  // addEventListener 是新 API，老 Safari 用 addListener
  if (_prefersDark.addEventListener) _prefersDark.addEventListener('change', onSchemeChange)
  else if (_prefersDark.addListener) _prefersDark.addListener(onSchemeChange)
}

const monacoOptions = reactive({
  fontFamily: 'Menlo, Monaco, Consolas, "Courier New", monospace',
  readOnly: true,
  automaticLayout: true,
  wordWrap: 'on',
  minimap: { enabled: true },
  theme: currentTheme.value,
  fontSize: 14
})

// Monaco编辑器实例和装饰引用
let monacoGlobal = null
let monacoInstance = null
let searchDecorations = [] // 搜索高亮装饰ID数组
let functionHighlightDecorations = [] // 函数索引高亮装饰ID数组
let monacoReady = false // 标记Monaco编辑器是否完全初始化完成
let pendingScrollActions = [] // 缓存等待执行的滚动操作

function resolveMonacoGlobal(candidate, editor) {
  const candidates = [candidate, monacoGlobal, monacoApi, editor?.$monaco]
  if (typeof window !== 'undefined') {
    candidates.push(window.monaco, window.__monaco__, window?.monaco?.monaco)
  }

  for (const item of candidates) {
    if (item && typeof item.languages?.registerCompletionItemProvider === 'function') {
      monacoGlobal = item
      break
    }
  }

  return !!monacoGlobal
}

function flushPendingScrollActions() {
  if (!pendingScrollActions.length) return
  if (!monacoReady || !monacoInstance) return

  const tasks = [...pendingScrollActions]
  pendingScrollActions = []

  tasks.forEach((action, idx) => {
    try {
      console.log('[FileBrowser][FunctionSelect] 执行待处理定位任务', idx + 1)
      action()
    } catch (error) {
      console.error('[FileBrowser][FunctionSelect] 执行待处理定位任务失败', error)
    }
  })
}
// 文件编辑锁定状态
const fileEditLocked = ref(true) // 默认为只读模式
const hasUnsavedChanges = ref(false) // 是否有未保存的更改
const isAutoSaving = ref(false) // 是否正在自动保存

// 时间线功能相关状态
const showTimeline = ref(false)
const fileHistory = ref([]) // 文件历史记录
const currentHistoryIndex = ref(-1) // 当前查看的历史版本索引
const historyStats = ref(null) // 历史统计信息

/* NEW ─ onEditorMounted：注册快捷键、补全、装饰 */
function onEditorMounted(editor, monaco) {
  if (!editor) return
  console.log('Monaco编辑器正在挂载')

  resolveMonacoGlobal(monaco, editor)
  monacoInstance = editor
  cursorListener?.dispose()
  readerLine.value = editor.getPosition()?.lineNumber || 1
  cursorListener = editor.onDidChangeCursorPosition(({ position }) => {
    readerLine.value = position.lineNumber
  })
  monacoReady = true
  console.log('Monaco编辑器初始化完成')

  monacoBridge.register(editor, monaco, {
    markerOwner: 'filebrowser.monaco',
    theme: currentTheme.value
  })

  editor.updateOptions({
    theme: currentTheme.value,
    readOnly: fileEditLocked.value,
    suggestOnTriggerCharacters: true,
    snippetSuggestions: 'inline'
  })

  flushPendingScrollActions()

  setupContentChangeListener(editor)
  setupEditorShortcuts(editor)
  console.log('Monaco全局对象解析结果:', !!monacoGlobal)

  const model = editor.getModel?.()
  const langId = model?.getLanguageId?.() || 'plaintext'

  if (resolveMonacoGlobal(monacoGlobal, editor) && monacoGlobal?.languages) {
    monacoGlobal.languages.registerCompletionItemProvider(langId, {
      triggerCharacters: ['.'],
      provideCompletionItems: () => ({
        suggestions: [
          {
            label: 'helloWorld',
            kind: monacoGlobal.languages.CompletionItemKind.Snippet,
            insertText: 'console.log("Hello, Monaco!");',
            insertTextRules: monacoGlobal.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            documentation: '打印 "Hello, Monaco!" 到控制台'
          }
        ]
      })
    })
  }
}

/**
 * 通过文件扩展名推断 Monaco 语言
 */
const languageMap = {
  js: 'javascript',
  ts: 'typescript',
  vue: 'javascript',
  java: 'java',
  go: 'go',
  py: 'python',
  rb: 'ruby',
  c: 'c',
  h: 'c',
  glsl: 'c',
  cpp: 'cpp',
  html: 'html',
  css: 'css',
  json: 'json',
  xml: 'xml',
  sh: 'shell',
  php: 'php',
  sql: 'sql',
  md: 'markdown',
  yaml: 'yaml',
  yml: 'yaml',
  jsx: 'javascript',
  tsx: 'typescript'
}

// 设置编辑器快捷键
function setupEditorShortcuts(editor) {
  if (!editor || !monacoGlobal) return

  // Ctrl/Cmd + S: 保存文件
  editor.addCommand(monacoGlobal.KeyMod.CtrlCmd | monacoGlobal.KeyCode.KeyS, () => {
    saveCurrentFile()
  })

  // Ctrl/Cmd + Z: 撤销
  editor.addCommand(monacoGlobal.KeyMod.CtrlCmd | monacoGlobal.KeyCode.KeyZ, () => {
    if (!editor.hasTextFocus()) return
    editor.trigger('keyboard', 'undo', null)
  })

  // Ctrl/Cmd + Y 或 Ctrl/Cmd + Shift + Z: 重做
  editor.addCommand(monacoGlobal.KeyMod.CtrlCmd | monacoGlobal.KeyCode.KeyY, () => {
    if (!editor.hasTextFocus()) return
    editor.trigger('keyboard', 'redo', null)
  })

  editor.addCommand(
    monacoGlobal.KeyMod.CtrlCmd | monacoGlobal.KeyMod.Shift | monacoGlobal.KeyCode.KeyZ,
    () => {
      if (!editor.hasTextFocus()) return
      editor.trigger('keyboard', 'redo', null)
    }
  )

  // Ctrl/Cmd + A: 全选
  editor.addCommand(monacoGlobal.KeyMod.CtrlCmd | monacoGlobal.KeyCode.KeyA, () => {
    if (!editor.hasTextFocus()) return
    editor.trigger('keyboard', 'editor.action.selectAll', null)
  })

  // Ctrl/Cmd + F: 查找
  editor.addCommand(monacoGlobal.KeyMod.CtrlCmd | monacoGlobal.KeyCode.KeyF, () => {
    editor.trigger('keyboard', 'actions.find', null)
  })

  // Ctrl/Cmd + H: 替换
  editor.addCommand(monacoGlobal.KeyMod.CtrlCmd | monacoGlobal.KeyCode.KeyH, () => {
    editor.trigger('keyboard', 'editor.action.startFindReplaceAction', null)
  })

  // Ctrl/Cmd + D: 复制当前行
  editor.addCommand(monacoGlobal.KeyMod.CtrlCmd | monacoGlobal.KeyCode.KeyD, () => {
    editor.trigger('keyboard', 'editor.action.copyLinesDownAction', null)
  })

  // Alt + Shift + 上箭头: 向上复制行
  editor.addCommand(
    monacoGlobal.KeyMod.Alt | monacoGlobal.KeyMod.Shift | monacoGlobal.KeyCode.UpArrow,
    () => {
      editor.trigger('keyboard', 'editor.action.copyLinesUpAction', null)
    }
  )

  // Alt + Shift + 下箭头: 向下复制行
  editor.addCommand(
    monacoGlobal.KeyMod.Alt | monacoGlobal.KeyMod.Shift | monacoGlobal.KeyCode.DownArrow,
    () => {
      editor.trigger('keyboard', 'editor.action.copyLinesDownAction', null)
    }
  )

  console.log('编辑器快捷键设置完成')
}

// 保存当前文件
async function saveCurrentFile() {
  if (fileEditLocked.value || !selectedFileName.value) {
    store.dispatch('snackbar/showSnackbar', {
      message: '无法保存：文件处于只读模式或没有内容',
      color: 'warning'
    })
    return
  }

  try {
    isAutoSaving.value = true
    const currentFilePath = getActiveFilePath()

    // 保存文件到磁盘
    await window.electron.saveFile(currentFilePath, fileContent.value, { encoding: 'utf-8' })

    // 保存到历史记录
    await saveToHistory(currentFilePath, fileContent.value, '手动保存')

    hasUnsavedChanges.value = false

    store.dispatch('snackbar/showSnackbar', {
      message: `文件已保存: ${window.electron.path.basename(currentFilePath)}`,
      color: 'success'
    })
  } catch (error) {
    console.error('保存文件失败:', error)
    store.dispatch('snackbar/showSnackbar', {
      message: `保存失败：${error.message}`,
      color: 'error'
    })
  } finally {
    isAutoSaving.value = false
  }
}

// 根据文件扩展名获取语言类型
function getFileLanguage(filename) {
  if (!filename) return 'plaintext'

  const ext = window.electron.path.extname(filename).slice(1).toLowerCase()

  return languageMap[ext] || 'shell'
}

function ensureEditorModelLanguage(filePath) {
  if (!monacoInstance || !monacoGlobal?.editor || !filePath) return
  resolveMonacoGlobal(null, monacoInstance)
  if (!monacoGlobal?.editor) return
  const model = monacoInstance.getModel?.()
  if (!model) return

  const filename = window.electron.path.basename(filePath)
  const languageId = getFileLanguage(filename)

  if (languageId && model.getLanguageId?.() !== languageId) {
    try {
      monacoGlobal.editor.setModelLanguage(model, languageId)
      console.debug('[FileBrowser] 已将模型语言切换为', languageId)
      monacoBridge.updateModelLanguage(languageId)
    } catch (error) {
      console.warn('[FileBrowser] 设置模型语言失败', error)
    }
  }
}

// 默认主题设置
const darkHighlightTheme = 'gradient-dark' // 暗色主题默认值
const lightHighlightTheme = 'mono-blue' // 亮色主题默认值

// 用户自定义主题（从localStorage读取）

// 监听主题变化并加载对应的高亮样式
const loadHighlightTheme = (themeName) => {
  // 移除之前加载的样式
  const prevStyle = document.getElementById('highlight-theme-style')
  if (prevStyle) {
    console.log(`[FileBrowser] 已移除之前的高亮主题样式: ${prevStyle.href}`)
    prevStyle.remove()
  }

  // 创建并加载新样式
  const link = document.createElement('link')
  link.id = 'highlight-theme-style'
  link.rel = 'stylesheet'
  // 使用 public 目录下的主题样式
  link.href = `/hljs/${themeName}.css`
  document.head.appendChild(link)

  highlightTheme.value = themeName
  console.log(`[FileBrowser] 已加载高亮主题: ${themeName}`)

  // 强制重新渲染代码高亮
  nextTick(() => {
    if (fileContent.value && isCodeFile.value) {
      // 强制重新渲染代码高亮
      const tempContent = fileContent.value
      fileContent.value = ''
      nextTick(() => {
        fileContent.value = tempContent
        // 重新应用语法高亮
        setTimeout(() => {
          const codeBlocks = document.querySelectorAll('pre code')
          codeBlocks.forEach((block) => {
            hljs.highlightElement(block)
          })
        }, 100)
      })
    }
  })
}

// 检测当前主题
const checkTheme = () => {
  // 优先检测系统主题偏好
  const systemPrefersDark =
    window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches

  // 检查 Vuetify 主题状态（如果存在）
  const vuetifyDark =
    document.body.classList.contains('v-theme--dark') ||
    document.documentElement.classList.contains('v-theme--dark')

  // 综合判断当前主题（优先系统设置，其次Vuetify状态）
  // 艺术版的代码区是独立浅色工作面，不继承 OS/Vuetify 暗色。
  const isDark = !isArtStyle.value && (systemPrefersDark || vuetifyDark)
  isDarkTheme.value = isDark
  applyMonacoTheme(isDark)
  console.log(
    '[FileBrowser] 当前主题:',
    isDark ? '暗色' : '亮色',
    '(系统偏好:',
    systemPrefersDark,
    ', Vuetify:',
    vuetifyDark,
    ')'
  )

  // 根据主题加载对应的高亮样式
  const themeToUse = isDark
    ? localStorage.getItem('userDarkTheme') || darkHighlightTheme
    : localStorage.getItem('userLightTheme') || lightHighlightTheme

  loadHighlightTheme(themeToUse)

  // 更新各种输入框和选择器样式
  nextTick(() => {
    const applyImportant = (el, prop, val) => el?.style?.setProperty(prop, val, 'important')

    document.querySelectorAll('.custom-search-input, .quick-find-input').forEach((el) => {
      if (isDark) {
        applyImportant(el, 'background', '#1e1e1e')
        applyImportant(el, 'color', '#e2e8f0')
        applyImportant(el, 'border', '1px solid #4a5568')
      } else {
        applyImportant(el, 'background', 'white')
        applyImportant(el, 'color', 'inherit')
        applyImportant(el, 'border', '1px solid #d1d5db')
      }
    })

    document.querySelectorAll('.ant-select-selector').forEach((el) => {
      if (isDark) {
        applyImportant(el, 'background', '#1e1e1e')
        applyImportant(el, 'border-color', '#4a5568')
        applyImportant(el, 'color', '#e2e8f0')
      } else {
        applyImportant(el, 'background', 'white')
        applyImportant(el, 'border-color', '#d1d5db')
        applyImportant(el, 'color', 'inherit')
      }
    })

    document.querySelectorAll('.ant-select-dropdown').forEach((el) => {
      if (isDark) {
        applyImportant(el, 'background', '#1e1e1e')
        applyImportant(el, 'border-color', '#4a5568')
      } else {
        applyImportant(el, 'background', 'white')
        applyImportant(el, 'border-color', '#d1d5db')
      }
    })

    document.querySelectorAll('.ant-select-item').forEach((el) => {
      if (isDark) {
        applyImportant(el, 'color', '#e2e8f0')
        applyImportant(el, 'background', 'transparent')
      } else {
        applyImportant(el, 'color', 'inherit')
        applyImportant(el, 'background', 'transparent')
      }
    })
  })
}

// 设置主题变化的监听器
const setupThemeObserver = () => {
  // 使用 MutationObserver 监听 body 类变化
  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      if (mutation.attributeName === 'class') {
        checkTheme()
      }
    })
  })

  observer.observe(document.body, { attributes: true })

  // 监听系统主题变化
  const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
  const handleSystemThemeChange = (e) => {
    console.log('[FileBrowser] 系统主题变化:', e.matches ? '暗色' : '亮色')
    checkTheme()
  }

  // 添加系统主题变化监听器
  if (mediaQuery.addEventListener) {
    mediaQuery.addEventListener('change', handleSystemThemeChange)
  } else {
    // 兼容旧版浏览器
    mediaQuery.addListener(handleSystemThemeChange)
  }

  // 初始检查主题
  checkTheme()

  return { observer, mediaQuery, handleSystemThemeChange }
}

// 主题观察器实例
let themeObservers = null

// 组件挂载时初始化主题观察器
onMounted(() => {
  // 初始化主题观察器
  themeObservers = setupThemeObserver()
  console.log('[FileBrowser] 主题观察器已初始化')

  // 修复点3：如果没有用户偏好，则跟随系统/Vuetify 的暗/亮模式作为初始 Monaco 主题
  const saved = localStorage.getItem('fileBrowser.highlightDark')
  if (isArtStyle.value || saved === null) applyMonacoTheme(isDarkTheme.value)
})

watch(isArtStyle, () => {
  checkTheme()
})

// 组件卸载时清理主题观察器
onUnmounted(() => {
  if (themeObservers) {
    // 清理DOM变化观察器
    if (themeObservers.observer) {
      themeObservers.observer.disconnect()
    }

    // 清理系统主题变化监听器
    if (themeObservers.mediaQuery && themeObservers.handleSystemThemeChange) {
      if (themeObservers.mediaQuery.removeEventListener) {
        themeObservers.mediaQuery.removeEventListener(
          'change',
          themeObservers.handleSystemThemeChange
        )
      } else {
        // 兼容旧版浏览器
        themeObservers.mediaQuery.removeListener(themeObservers.handleSystemThemeChange)
      }
    }

    themeObservers = null
    console.log('[FileBrowser] 主题观察器已清理')
  }

  clearFunctionHighlight()
  monacoBridge.release()
})

// 定义 props（支持传入本地路径及一些控制参数）
const props = defineProps({
  resourceSessionId: {
    type: String,
    default: null
  },
  localPath: {
    type: String,
    default: ''
  },
  forceReplace: {
    type: String,
    default: 'false'
  },
  forceDeep: {
    type: Boolean,
    default: false
  },
  rootPath: {
    type: String,
    default: ''
  }
})

const managedEntries = ref([])
const managedNextCursor = ref(null)
const managedParentFileEntryId = ref(null)
const managedFileContent = ref('')
const managedError = ref('')
let managedSessionClosed = false

async function loadManagedEntries(fileEntryId = null, cursor = null, append = false) {
  managedError.value = ''
  const input = {
    resourceSessionId: props.resourceSessionId,
    limit: 128
  }
  if (fileEntryId !== null) input.fileEntryId = fileEntryId
  if (cursor !== null) input.cursor = cursor
  try {
    const result = await window.githavePaperclipResources.listFiles(input)
    managedEntries.value = append
      ? [...managedEntries.value, ...result.entries]
      : result.entries
    managedNextCursor.value = result.nextCursor
    managedParentFileEntryId.value = fileEntryId
    if (!append) managedFileContent.value = ''
  } catch {
    managedError.value = 'Unable to load this read-only file list.'
  }
}

async function readManagedFile(managedEntry) {
  managedError.value = ''
  let offset = 0
  const chunks = []
  try {
    while (true) {
      const result = await window.githavePaperclipResources.readFileChunk({
        resourceSessionId: props.resourceSessionId,
        fileEntryId: managedEntry.fileEntryId,
        offset,
        limit: 262144
      })
      if (result.fileEntryId !== managedEntry.fileEntryId || result.offset !== offset) {
        throw new Error('Managed file chunk identity changed')
      }
      const bytes = Uint8Array.from(atob(result.bytesBase64), (character) =>
        character.charCodeAt(0))
      chunks.push(bytes)
      offset += bytes.byteLength
      if (result.eof) break
    }
    const totalBytes = chunks.reduce((total, chunk) => total + chunk.byteLength, 0)
    const combined = new Uint8Array(totalBytes)
    let position = 0
    for (const chunk of chunks) {
      combined.set(chunk, position)
      position += chunk.byteLength
    }
    managedFileContent.value = new TextDecoder('utf-8', { fatal: false }).decode(combined)
  } catch {
    managedFileContent.value = ''
    managedError.value = 'Unable to read this file through the read-only session.'
  }
}

async function closeManagedFileSession() {
  if (!props.resourceSessionId || managedSessionClosed) return
  managedSessionClosed = true
  try {
    await window.githavePaperclipResources.closeSession({
      resourceSessionId: props.resourceSessionId
    })
  } catch {
    // Main owns revocation; the renderer cannot recover or replace this session.
  }
}

// 响应式数据
const progressDialog = ref(false)
const router = useRouter()
const markdownMode = ref('preview') // 'preview' | 'edit'
const progress = ref(0)
const progressTitle = ref('')
const progressMessage = ref('')
let progressTimer = null

// —— 索引进度（SpaceLens 同款）——
const indexProgressVisible = ref(false)
const indexProgressData = ref({
  progress: 0,
  totalFiles: 0,
  scannedFiles: 0,
  currentFile: '',
  remainingFiles: 0,
  totalFunctions: 0,
  estimatedTime: ''
})
let indexProgressTimer = null
const pendingReportAction = ref(null)
const confirmedIndexTargets = new Map()

function getIndexConfirmKey(targetPath) {
  try {
    if (newRootPath.value) {
      const relative = window.electron.path.relative(
        newRootPath.value,
        targetPath || newRootPath.value
      )
      return `${newRootPath.value}::${relative || '__root__'}`
    }
  } catch (error) {
    console.warn('[FileBrowser] 生成索引确认键失败:', error)
  }
  return targetPath || '__unknown__'
}

function markIndexConfirmed(targetPath) {
  confirmedIndexTargets.set(getIndexConfirmKey(targetPath), true)
}

function clearIndexConfirmation(targetPath) {
  confirmedIndexTargets.delete(getIndexConfirmKey(targetPath))
}

function resetIndexConfirmations() {
  confirmedIndexTargets.clear()
}

function hasConfirmedIndex(targetPath) {
  return confirmedIndexTargets.has(getIndexConfirmKey(targetPath))
}

// —— 报告/流程图弹窗（SpaceLens 同款）——
const analysisReportDrawerVisible = ref(false)
const modalRepoID = ref('')
const modalTargetPath = ref('')
const modalScopeText = ref('')
const wholeCode = ref(false)
const apiType = ref('')
const count = ref(0)
// 轻量权重配置传递（沿用 SpaceLens 默认值）
const weightConfig = ref({ alpha: 0.2, beta: 0.2, gamma: 0.1, delta: 0.5 })

// 控制是否处于加载状态
const loading = ref(true)
const treeRef = ref(null) // Reference to the el-tree-v2 component
const searchQuery = ref('') // Search query for filtering the tree
const filteredTreeData = ref([]) // Filtered tree data based on search
const searchConfig = ref({
  maxResults: 100, // 最大搜索结果数量
  maxDepth: 5, // 最大搜索深度
  isSearching: false, // 是否正在搜索
  searchProgress: 0 // 搜索进度
})
const treeKey = ref(0) // 用于强制重新渲染树组件
const tabs = ref([])
const activeTab = ref(null)
const breadcrumbs = ref([])
const currentTab = ref(null)
const fileContent = ref('')
const selectedFileName = ref('')
const selectedFilePath = ref('')
const renderedDocx = ref('')
const renderedXlsx = ref('')
const selectedFileUrl = ref('')
const desk = inject(workspaceKey, null)
const readerLine = ref(0)
const readingFocus = ref(false)
const searchBox = ref(null)
let cursorListener = null
const newRootPath = ref('')
const pathSuggestions = ref([])
const readingRepo = computed(() => {
  if (props.resourceSessionId || !newRootPath.value || desk?.state.status !== 'ready') return null
  return desk.state.repos.find((repo) => repo.path === newRootPath.value)
})
function openReadingPlan() {
  if (!readingRepo.value) return
  return desk.open('/paperclip', readingRepo.value)
}
function goToReaderLine() {
  monacoInstance?.focus()
  monacoInstance?.getAction('editor.action.gotoLine')?.run()
}
function openPlanFromEditor() {
  const repo = readingRepo.value
  if (!repo) return
  const editor = monacoInstance
  const model = isCodeFile.value && editor?.getModel()
  const reference =
    model && !model.isDisposed() && tabs.value[activeTab.value]?.path === selectedFilePath.value
      ? readerPlanContext({
          repoId: repo.id,
          root: repo.path,
          file: selectedFilePath.value,
          managed: props.resourceSessionId,
          selection: editor.getSelection(),
          lineCount: model.getLineCount()
        })
      : null
  return openWithReaderContext(desk.state, reference, openReadingPlan)
}
async function focusTreeSearch() {
  readingFocus.value = false
  showLeftPanel.value = true
  await nextTick()
  searchBox.value?.querySelector('input')?.focus()
}

// Monaco reuses a single editor across files. Keep only per-tab coordinates in memory.
const readerPositions = new WeakMap()
watch(selectedFilePath, async (path, previousPath) => {
  const previousTab = tabs.value.find((tab) => tab.path === previousPath)
  const position = monacoInstance?.getPosition()
  if (previousTab && position) {
    readerPositions.set(previousTab, {
      position,
      scrollTop: monacoInstance.getScrollTop(),
      scrollLeft: monacoInstance.getScrollLeft()
    })
  }
  if (!path || !previousPath) return

  await nextTick()
  if (path !== selectedFilePath.value || !monacoInstance?.getModel()) return
  const tab = tabs.value.find((item) => item.path === path)
  const saved = readerPositions.get(tab)
  monacoInstance.setPosition(saved?.position ?? { lineNumber: 1, column: 1 })
  monacoInstance.setScrollPosition({
    scrollTop: saved?.scrollTop ?? 0,
    scrollLeft: saved?.scrollLeft ?? 0
  })
})

const showWorkspaceDialog = ref(false)
const workspaceSearchQuery = ref('')
const filteredWorkspaces = computed(() => {
  const q = workspaceSearchQuery.value ? workspaceSearchQuery.value.trim().toLowerCase() : ''
  if (!q) return pathSuggestions.value
  return pathSuggestions.value.filter(
    (item) =>
      (item.title && item.title.toLowerCase().includes(q)) ||
      (item.name && item.name.toLowerCase().includes(q)) ||
      (item.value && item.value.toLowerCase().includes(q))
  )
})
const openNodes = ref([])
// 初始化时目录树为空，不自动加载根目录
const treeData = ref([])
const codeIndex = ref(null)
const hoveredFunction = ref(null)
// Code structure search
const codeStructureSearch = ref('')
// Intelligence Dashboard: expanded function rows (progressive disclosure)
const expandedFunctions = ref(new Set())

function toggleFunctionExpand(fnKey) {
  if (expandedFunctions.value.has(fnKey)) {
    expandedFunctions.value.delete(fnKey)
  } else {
    expandedFunctions.value.add(fnKey)
  }
  // Force reactivity update
  expandedFunctions.value = new Set(expandedFunctions.value)
}

// 切换文件 / 索引刷新时默认展开所有函数行；用户后续手动收起仍生效，
// 直到下次 codeIndex.functions 引用变化才再次重置。
watch(
  () => codeIndex.value && codeIndex.value.functions,
  (functions) => {
    if (!functions) {
      expandedFunctions.value = new Set()
      return
    }
    const keys = new Set()
    for (const [filePath, fns] of Object.entries(functions)) {
      if (!Array.isArray(fns)) continue
      for (const fn of fns) {
        const name = fn?.name
        if (name) keys.add(`${filePath}-${name}`)
      }
    }
    expandedFunctions.value = keys
  },
  { immediate: true }
)

// Complexity heatmap color mapping
function getComplexityLevel(complexity) {
  const val = Number(complexity) || 0
  if (val <= 3) return 'low'
  if (val <= 6) return 'mid'
  if (val <= 9) return 'high'
  return 'critical'
}

function getComplexityPercent(complexity) {
  const val = Math.min(Number(complexity) || 0, 12)
  return Math.round((val / 12) * 100)
}

// Dashboard stats computed
function getDashboardStats(functions) {
  if (!functions) return { total: 0, avgComplexity: 0 }
  let total = 0
  let sumComplexity = 0
  Object.values(functions).forEach(fnList => {
    if (Array.isArray(fnList)) {
      total += fnList.length
      fnList.forEach(fn => { sumComplexity += (Number(fn.complexity) || 0) })
    }
  })
  return {
    total,
    avgComplexity: total > 0 ? (sumComplexity / total).toFixed(1) : 0
  }
}
// AI 描述相关
const currentFileAiDescription = ref('')
const aiDescriptionCache = ref(new Map()) // 缓存 AI 描述，避免重复请求
const aiDescriptionDebounceTimer = ref(null) // 防抖定时器
const aiDescriptionExpanded = ref(false) // AI 描述是否展开
const aiDescriptionMaxLength = 200 // AI 描述最大字符长度
const aiDescriptionRef = ref(null) // AI 描述元素的引用
// 目录树悬停提示相关
const hoverTooltip = ref({
  show: false,
  content: '',
  x: 0,
  y: 0,
  loading: false
})
const hoverDebounceTimer = ref(null) // 悬停防抖定时器
// 快速查找代码
const quickFindText = ref('')
const findResults = ref([])
const findCurrentIndex = ref(-1)

// 函数详情气泡浮窗
const functionTooltip = ref({
  show: false,
  x: 0,
  y: 0,
  loading: false,
  data: null,
  functionName: '',
  packageName: ''
})

// 文件操作对话框状态
const newFileDialog = ref(false)
const newFileName = ref('')
const newFolderDialog = ref(false)
const newFolderName = ref('')
const renameDialog = ref(false)
const renameValue = ref('')
const renameTargetPath = ref('')

// 右键菜单状态
const contextMenu = ref({
  show: false,
  x: 0,
  y: 0,
  items: [],
  target: null,
  targetType: null // 'tab' | 'file' | 'folder'
})

// 剪贴板状态
const clipboard = ref({
  type: null, // 'copy' | 'cut'
  path: null
})

// 侧边栏显示状态
const showLeftPanel = ref(true)
const showRightPanel = ref(true)

// 面板宽度与拖拽状态
const leftPanelWidth = ref(parseInt(localStorage.getItem('fileBrowser.leftWidth') || '280', 10))
const rightPanelWidth = ref(parseInt(localStorage.getItem('fileBrowser.rightWidth') || '320', 10))
const resizing = ref(null) // 'left' | 'right' | null
let startX = 0
let startLeftWidth = 0
let startRightWidth = 0

function startResizing(side, e) {
  resizing.value = side
  startX = e.clientX
  startLeftWidth = leftPanelWidth.value
  startRightWidth = rightPanelWidth.value
  document.body.classList.add('resizing')
  window.addEventListener('mousemove', onResizing)
  window.addEventListener('mouseup', stopResizing)
  e.preventDefault()
}

function onResizing(e) {
  if (!resizing.value) return
  const dx = e.clientX - startX
  if (resizing.value === 'left') {
    let next = startLeftWidth + dx
    next = Math.max(180, Math.min(next, Math.floor(window.innerWidth * 0.6)))
    leftPanelWidth.value = next
  } else if (resizing.value === 'right') {
    let next = startRightWidth - dx
    next = Math.max(220, Math.min(next, 600))
    rightPanelWidth.value = next
  }
}

function stopResizing() {
  if (!resizing.value) return
  window.removeEventListener('mousemove', onResizing)
  window.removeEventListener('mouseup', stopResizing)
  document.body.classList.remove('resizing')
  localStorage.setItem('fileBrowser.leftWidth', String(leftPanelWidth.value))
  localStorage.setItem('fileBrowser.rightWidth', String(rightPanelWidth.value))
  resizing.value = null
}

// 右键菜单图标定义
const menuIcons = {
  open: {
    viewBox: '0 0 24 24',
    path: 'M14,3V5H17.59L7.76,14.83L9.17,16.24L19,6.41V10H21V3M19,19H5V5H12V3H5C3.89,3 3,3.9 3,5V19A2,2 0 0,0 5,21H19A2,2 0 0,0 21,19V12H19V19Z'
  },
  folder: {
    viewBox: '0 0 24 24',
    path: 'M19,20H4C2.89,20 2,19.1 2,18V6C2,4.89 2.89,4 4,4H10L12,6H19A2,2 0 0,1 21,8H21L4,8V18L6.14,10H23.21L20.93,18.5C20.7,19.37 19.92,20 19,20Z'
  },
  copy: {
    viewBox: '0 0 24 24',
    path: 'M19,21H8V7H19M19,5H8A2,2 0 0,0 6,7V21A2,2 0 0,0 8,23H19A2,2 0 0,0 21,21V7A2,2 0 0,0 19,5M16,1H4A2,2 0 0,0 2,3V17H4V3H16V1Z'
  },
  cut: {
    viewBox: '0 0 24 24',
    path: 'M9.64,7.64C10.37,6.91 10.37,5.73 9.64,5C8.91,4.27 7.73,4.27 7,5C6.27,5.73 6.27,6.91 7,7.64C7.73,8.37 8.91,8.37 9.64,7.64M21.64,2.64L10.5,13.78L9.64,12.92L20.78,1.78L21.64,2.64M12.92,9.64L14.5,11.22L2.64,23.08L1.78,22.22L12.92,9.64M17,14C17.73,14.27 18.27,14.73 18.64,15.36C19,16 19,16.73 18.64,17.36C18.27,18 17.73,18.45 17,18.73C16.27,19 15.45,19 14.73,18.73C14,18.45 13.55,18 13.27,17.36C13,16.73 13,16 13.27,15.36C13.55,14.73 14,14.27 14.73,14C15.45,13.73 16.27,13.73 17,14Z'
  },
  paste: {
    viewBox: '0 0 24 24',
    path: 'M19,20H5V4H7V7H17V4H19M12,2A1,1 0 0,1 13,3A1,1 0 0,1 12,4A1,1 0 0,1 11,3A1,1 0 0,1 12,2M19,2H14.82C14.4,0.84 13.3,0 12,0C10.7,0 9.6,0.84 9.18,2H5A2,2 0 0,0 3,4V20A2,2 0 0,0 5,22H19A2,2 0 0,0 21,20V4A2,2 0 0,0 19,2Z'
  },
  newFile: {
    viewBox: '0 0 24 24',
    path: 'M14,2H6A2,2 0 0,0 4,4V20A2,2 0 0,0 6,22H18A2,2 0 0,0 20,20V8L14,2M18,20H6V4H13V9H18V20Z'
  },
  newFolder: {
    viewBox: '0 0 24 24',
    path: 'M10,4H4C2.89,4 2,4.89 2,6V18A2,2 0 0,0 4,20H20A2,2 0 0,0 22,18V8C22,6.89 21.1,6 20,6H12L10,4M15,9V12H18V14H15V17H13V14H10V12H13V9H15Z'
  },
  copyPath: {
    viewBox: '0 0 24 24',
    path: 'M10.59,13.41C11,13.8 11,14.4 10.59,14.81C10.2,15.2 9.6,15.2 9.19,14.81L7.05,12.67C6.64,12.26 6.64,11.65 7.05,11.24L9.19,9.1C9.6,8.69 10.2,8.69 10.59,9.1C11,9.5 11,10.1 10.59,10.51L9.67,11.43H14.32L13.4,10.51C13,10.1 13,9.5 13.4,9.1C13.8,8.69 14.4,8.69 14.81,9.1L16.95,11.24C17.35,11.65 17.35,12.26 16.95,12.67L14.81,14.81C14.4,15.2 13.8,15.2 13.4,14.81C13,14.4 13,13.8 13.4,13.41L14.32,12.49H9.67L10.59,13.41M12,2A10,10 0 0,1 22,12A10,10 0 0,1 12,22A10,10 0 0,1 2,12A10,10 0 0,1 12,2M12,4A8,8 0 0,0 4,12A8,8 0 0,0 12,20A8,8 0 0,0 20,12A8,8 0 0,0 12,4Z'
  },
  delete: {
    viewBox: '0 0 24 24',
    path: 'M19,4H15.5L14.5,3H9.5L8.5,4H5V6H19M6,19A2,2 0 0,0 8,21H16A2,2 0 0,0 18,19V7H6V19Z'
  },
  refresh: {
    viewBox: '0 0 24 24',
    path: 'M17.65,6.35C16.2,4.9 14.21,4 12,4A8,8 0 0,0 4,12A8,8 0 0,0 12,20C15.73,20 18.84,17.45 19.73,14H17.65C16.83,16.33 14.61,18 12,18A6,6 0 0,1 6,12A6,6 0 0,1 12,6C13.66,6 15.14,6.69 16.22,7.78L13,11H20V4L17.65,6.35Z'
  },
  rename: {
    viewBox: '0 0 24 24',
    path: 'M20.71,7.04C21.1,6.65 21.1,6 20.71,5.63L18.37,3.29C18,2.9 17.35,2.9 16.96,3.29L15.12,5.12L18.87,8.87M3,17.25V21H6.75L17.81,9.93L14.06,6.18L3,17.25Z'
  },
  expand: {
    viewBox: '0 0 24 24',
    path: 'M16.59,8.59L12,13.17L7.41,8.59L6,10L12,16L18,10L16.59,8.59Z'
  },
  collapse: {
    viewBox: '0 0 24 24',
    path: 'M7.41,15.41L12,10.83L16.59,15.41L18,14L12,8L6,14L7.41,15.41Z'
  },
  stats: {
    viewBox: '0 0 24 24',
    path: 'M22,21H2V3H4V19H6V17H10V19H12V16H16V19H18V17H22V21Z'
  }
}

// allowedExtensions 常量已删除，现在使用 checkIfTextFile 函数进行智能文件类型检测

// checkIfTextFile 函数：内容优先+mime兜底智能检测文本文件
async function checkIfTextFile(filePath) {
  try {
    // 目录直接返回 false
    try {
      const stats = await window.electron.getFileStats(filePath)
      if (stats && stats.isDirectory) return false
    } catch (error) {
      console.warn('获取文件状态失败:', error)
    }
    const isText = await window.electron.isText(filePath)
    console.log('isText', isText)
    return isText
  } catch (error) {
    console.error('检查文件类型失败:', error)
    return false
  }
}
const allowedFileName = [
  'Dockerfile',
  'README.md',
  'LICENSE',
  'CONTRIBUTING.md',
  'AUTHORS',
  'CHANGELOG.md',
  'HISTORY.md',
  'TODO.md',
  'FAQ.md',
  'README',
  'LICENSE',
  'CONTRIBUTING',
  'AUTHORS',
  'CHANGELOG',
  'HISTORY',
  'TODO',
  'FAQ'
]
const blacklistedExtensions = [
  '.zip',
  '.rar',
  '.7z',
  '.dmg',
  '.exe',
  '.tar',
  '.gz',
  '.iso',
  '.apk',
  '.jpg',
  '.png',
  '.gif',
  '.mp4',
  '.mp3',
  '.mpeg',
  '.mpg',
  '.avi',
  '.wmv',
  '.mov',
  '.flv',
  '.mkv',
  '.webm',
  '.ogg',
  '.ogv',
  '.ogm',
  '.ogx'
]
// Markdown 渲染器
const md = new MarkdownIt({
  linkify: true,
  // 代码高亮处理
  highlight: (str, lang) => {
    try {
      // 确保在高亮前已加载正确的主题样式
      nextTick(() => {
        // 如果当前没有加载主题，则检查并加载
        if (!document.getElementById('highlight-theme-style')) {
          checkTheme()
        }
      })

      if (lang && hljs.getLanguage(lang)) {
        return hljs.highlight(str, { language: lang }).value
      } else {
        return hljs.highlightAuto(str).value
      }
    } catch (e) {
      console.error('代码高亮错误:', e)
      return str
    }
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
      if (src && !src.startsWith('http') && !src.startsWith('data:') && !src.startsWith('//')) {
        // 使用占位符图片，避免CSP问题
        token.attrs[srcIndex][1] =
          'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMTAwIiBoZWlnaHQ9IjEwMCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48cmVjdCB3aWR0aD0iMTAwIiBoZWlnaHQ9IjEwMCIgZmlsbD0iI2Y2ZjhmYSIgc3Ryb2tlPSIjZDFkOWUwIiBzdHJva2Utd2lkdGg9IjIiIHN0cm9rZS1kYXNoYXJyYXk9IjUsMTAiLz48dGV4dCB4PSI1MCIgeT0iNTAiIGZvbnQtZmFtaWx5PSJBcmlhbCIgZm9udC1zaXplPSIxMiIgZmlsbD0iIzY1NmQ3NiIgZGV4dC1hbmNob3I9Im1pZGRsZSIgZHk9Ii4zZW0iPuWKoOi9veS4rS4uLjwvdGV4dD48L3N2Zz4='
        token.attrPush(['data-original-src', src])
        token.attrPush(['class', 'local-image-placeholder'])
        token.attrPush(['alt', '正在加载本地图片...'])
      }
    }

    return defaultImageRender(tokens, idx, options, env, renderer)
  }
})

// 计算属性：是否为代码文件（非 Markdown）
const isCodeFile = ref(false)

// 更新isCodeFile状态的函数
function getActiveFilePath() {
  if (currentTab.value?.path) return currentTab.value.path
  if (selectedFilePath.value) return selectedFilePath.value
  if (selectedFileName.value && newRootPath.value) {
    return window.electron.path.resolve(newRootPath.value, selectedFileName.value)
  }
  return ''
}

async function updateIsCodeFile() {
  const absPath = getActiveFilePath()

  if (!absPath) {
    isCodeFile.value = false
    return
  }

  const fileName = window.electron.path.basename(absPath)
  const isTextFile = await checkIfTextFile(absPath)
  isCodeFile.value = (isTextFile || allowedFileName.includes(fileName)) && !isMarkdown(absPath)
}

// 以下为各个辅助方法，均使用 Composition API 写法

// 处理链接点击（支持 Electron 调用）
function handleLinkClick(event) {
  let target = event.target
  while (target && target !== event.currentTarget) {
    if (target.tagName === 'A') {
      event.preventDefault()
      const url = target.getAttribute('href')
      if (window.electron && typeof window.electron.openNewWindow === 'function') {
        window.electron.openNewWindow(url)
      } else {
        window.open(url, '_blank')
      }
      break
    }
    target = target.parentNode
  }
}

async function initializePage() {
  loading.value = true
  try {
    await initialize(props.localPath)
  } catch (e) {
    console.error('初始化过程出错：', e)
  } finally {
    loading.value = false
  }
}

async function initialize(initialPath) {
  let rootDir = ''
  // 对URL编码的路径进行解码
  const isRepository = Boolean(initialPath && desk?.state.repos.some((repo) => repo.path === initialPath))
  const decodedInitialPath = initialPath && !isRepository ? decodeURIComponent(initialPath) : initialPath
  const decodedRootPath = props.rootPath ? decodeURIComponent(props.rootPath) : props.rootPath
  console.log('[FileBrowser] decodedInitialPath:', decodedInitialPath)
  console.log('[FileBrowser] decodedRootPath:', decodedRootPath)

  // 处理根路径的逻辑
  if (decodedRootPath) {
    // 如果提供了rootPath，取其上一层目录作为根路径
    rootDir = window.electron.path.dirname(decodedRootPath)
    console.log('[FileBrowser] 使用rootPath构建根路径:', rootDir)
    newRootPath.value = rootDir
  } else if (decodedInitialPath) {
    const ext = window.electron.path.extname(decodedInitialPath)
    const isFile = !isRepository && !!ext
    rootDir = isFile ? window.electron.path.dirname(decodedInitialPath) : decodedInitialPath
    console.log('[FileBrowser] 使用initialPath构建根路径:', rootDir)
    newRootPath.value = rootDir
  }

  // 如果有有效的根目录，加载目录树
  if (rootDir) {
    fileContent.value = ''
    await resetTree(rootDir)
    if (initialPath) {
      console.log('有initialPath，展开到该路径:', initialPath)
      // 使用 window.electron.path.extname 判断是否为文件
      const ext = window.electron.path.extname(initialPath)
      const isFile = !isRepository && !!ext

      if (isFile) {
        console.log('是文件，加载文件内容')
        await loadFileByType(initialPath)
        const breadcrumbPath = buildBreadcrumb(initialPath)
        addOrSwitchTab({
          path: initialPath,
          name: window.electron.path.basename(initialPath),
          breadcrumbs: breadcrumbPath
        })
      } else {
        console.log('不是文件，选择该路径')
        handleNodeSelection([initialPath])
      }
    } else {
      console.log('没有initialPath，选择根路径')
      handleNodeSelection([rootDir])
    }
  }

  resetRoot()
}

function resetRoot() {
  loadPathSuggestions() // always load to populate welcome screen
  if (!newRootPath.value) return
  resetTree(newRootPath.value).then(() => {
    handleNodeSelection([newRootPath.value])
    tabs.value = []
    breadcrumbs.value = []
  })
}

// 处理路径选择变更，只在用户实际选择或清除路径时触发重置
function onPathSelectionChanged(newPath) {
  console.log('[FileBrowser] 路径选择变更：', newPath)
  resetIndexConfirmations()
  // 如果用户选择了路径（新路径或者已有路径）
  if (newPath !== null && newPath !== undefined && newPath !== '') {
    // 更新标签页标题：代码视窗·{repo.name}
    try {
      const matched = pathSuggestions.value.find((i) => i.value === newPath)
      if (matched) {
        store.dispatch('tabs/setActiveTabTitle', `代码视窗·${matched.name || matched.title}`)
        // 使用正确的事件方式更新标签页标题
        const title = `代码视窗·${matched.name || matched.title}`
        window.dispatchEvent(
          new CustomEvent('tabs:set-title', {
            detail: { title }
          })
        )
        // 更新路由，以便刷新时保留路径
        router.replace({ name: 'finder', params: { localPath: newPath } }).catch(() => {})
      }
    } catch {
      // 忽略错误
    }
    // 更新目录树
    resetTree(newPath).then(() => {
      handleNodeSelection([newPath])
      tabs.value = []
      breadcrumbs.value = []
    })
    // 清空文件内容和预览区域，防止切换目录时残留上次的内容
    fileContent.value = ''
    renderedDocx.value = ''
    renderedXlsx.value = ''
    selectedFileUrl.value = ''
    selectedFileName.value = ''
    selectedFilePath.value = ''
    updateIsCodeFile() // 更新代码文件状态
  } else {
    // 用户清除了路径选择（包括 undefined/null/空字符串）
    tabs.value = []
    breadcrumbs.value = []
    fileContent.value = ''
    treeData.value = []
    renderedDocx.value = ''
    renderedXlsx.value = ''
    selectedFileUrl.value = ''
    selectedFileName.value = ''
    selectedFilePath.value = ''
    updateIsCodeFile() // 更新代码文件状态
  }
  showLeftPanel.value = true
  showRightPanel.value = true
}

function isPDF(fileName) {
  return window.electron.path.extname(fileName).toLowerCase() === '.pdf'
}
function isDocx(fileName) {
  return ['.doc', '.docx'].includes(window.electron.path.extname(fileName).toLowerCase())
}
function isXlsx(fileName) {
  return window.electron.path.extname(fileName).toLowerCase() === '.xlsx'
}
function isMarkdown(fileName) {
  const ext = window.electron.path.extname(fileName).toLowerCase()
  return ['.md', '.markdown'].includes(ext)
}
function getPDFUrl() {
  return selectedFileUrl.value
}

const LARGE_FILE_MAX_LINES = 100000

async function loadFileByType(selectedPath) {
  // —— 先判定是否目录 ——
  let isDir = false
  // 1. 如果树里已有这个节点，直接用它的 isDirectory
  const node = findNodeByPath(treeData.value, selectedPath)
  if (node) {
    isDir = node.isDirectory
  } else {
    // 2. 否则尝试用 readDirectory，如果能读通就是目录
    try {
      await window.electron.readDirectory(selectedPath)
      isDir = true
    } catch {
      isDir = false
    }
  }
  if (isDir) {
    console.log(`跳过目录读取：${selectedPath}`)
    return
  }

  // 早于任何读取操作新增：
  const extLower = window.electron.path.extname(selectedPath).toLowerCase()
  if (blacklistedExtensions.includes(extLower)) {
    store.dispatch('snackbar/showSnackbar', {
      message: `暂不支持在线预览 " ${extLower} " 文件`,
      type: 'warning'
    })
    return // ⛔ 直接跳过，绝不 readFile
  }

  // —— 真正开始按类型读取文件 ——
  try {
    if (isPDF(selectedPath)) {
      const buffer = await window.electron.readFile(selectedPath)
      const blob = new Blob([buffer], { type: 'application/pdf' })
      updateFileState(selectedPath, { selectedFileUrl: URL.createObjectURL(blob) })
    } else if (isDocx(selectedPath)) {
      const buffer = await window.electron.readFile(selectedPath)
      const arrayBuffer = convertBuffer(buffer)
      updateFileState(selectedPath, { renderedDocx: await renderDocx(arrayBuffer) })
    } else if (isXlsx(selectedPath)) {
      const buffer = await window.electron.readFile(selectedPath)
      const arrayBuffer = convertBuffer(buffer)
      updateFileState(selectedPath, { renderedXlsx: renderXlsx(arrayBuffer) })
    } else {
      // 判断文件大小，超过10MB则懒加载
      try {
        const stat = await window.electron.stat(selectedPath)
        const maxSize = 10 * 1024 * 1024
        if (stat.size > maxSize) {
          // 懒加载逻辑：先加载固定行数上限
          const stream = await window.electron.createReadStream(selectedPath, { encoding: 'utf-8' })
          let content = ''
          const maxLines = LARGE_FILE_MAX_LINES
          for await (const chunk of stream) {
            content += chunk
            let lines = content.split(/\r?\n/)
            if (lines.length >= maxLines) {
              content =
                lines.slice(0, maxLines).join('\n') +
                `\n...\n(文件过大，仅显示前${LARGE_FILE_MAX_LINES}行)`
              break
            }
          }
          updateFileState(selectedPath, {
            fileContent: content,
            isLargeFile: true,
            loadedLines: maxLines,
            totalSize: stat.size
          })
        } else {
          const content = await window.electron.readFile(selectedPath, { encoding: 'utf-8' })
          updateFileState(selectedPath, { fileContent: content, isLargeFile: false })
        }
      } catch (err) {
        updateFileState(selectedPath, { fileContent: `读取文件失败：${err.message}` })
      }
    }
  } catch (err) {
    console.error('加载文件失败：', err)
    updateFileState(selectedPath, { fileContent: `读取文件失败：${err.message}` })
  }
}

function updateFileState(selectedPath, updates) {
  selectedFileName.value = window.electron.path.basename(selectedPath)
  selectedFilePath.value = selectedPath
  updateIsCodeFile() // 更新代码文件状态
  Object.keys(updates).forEach((key) => {
    if (key === 'fileContent') {
      fileContent.value = updates[key]
    } else if (key === 'renderedDocx') {
      renderedDocx.value = updates[key]
    } else if (key === 'renderedXlsx') {
      renderedXlsx.value = updates[key]
    } else if (key === 'selectedFileUrl') {
      selectedFileUrl.value = updates[key]
    }
  })

  clearFunctionHighlight()

  // 加载代码索引（异步执行，不阻塞界面）
  nextTick(() => {
    if (selectedPath && monacoInstance) {
      ensureEditorModelLanguage(selectedPath)
      monacoInstance.updateOptions({
        readOnly: fileEditLocked.value
      })
      monacoBridge.updateOptions({ readOnly: fileEditLocked.value })
    }

    if (isCodeFile.value && selectedPath) {
      loadCodeIndex(selectedPath)
      // 同时加载 AI 描述
      debouncedLoadFileAiDescription(selectedPath)
    } else {
      codeIndex.value = null
      currentFileAiDescription.value = ''
    }
  })
}

function restoreState(tab) {
  selectedFileName.value = tab.selectedFileName || window.electron.path.basename(tab.path)
  selectedFilePath.value = tab.path || ''
  updateIsCodeFile() // 更新代码文件状态
  fileContent.value = tab.fileContent || ''
  renderedDocx.value = tab.renderedDocx || ''
  renderedXlsx.value = tab.renderedXlsx || ''
  selectedFileUrl.value = tab.selectedFileUrl || ''
  breadcrumbs.value = tab.breadcrumbs || []

  clearFunctionHighlight()

  if (tab.path && monacoInstance) {
    ensureEditorModelLanguage(tab.path)
    monacoInstance.updateOptions({
      readOnly: fileEditLocked.value
    })
    monacoBridge.updateOptions({ readOnly: fileEditLocked.value })
  }

  // 如果是代码文件，加载代码索引和 AI 描述
  if (isCodeFile.value && tab.path) {
    loadCodeIndex(tab.path)
    debouncedLoadFileAiDescription(tab.path)
  }
}

function addOrSwitchTab(tabData) {
  let tab = tabs.value.find((t) => t.path === tabData.path)
  if (!tab) {
    tab = {
      fileContent: fileContent.value,
      renderedDocx: renderedDocx.value,
      renderedXlsx: renderedXlsx.value,
      selectedFileUrl: selectedFileUrl.value,
      selectedFileName: selectedFileName.value,
      ...tabData
    }
    tabs.value.push(tab)
  }
  activeTab.value = tabs.value.indexOf(tab)
  currentTab.value = tabs.value[activeTab.value]
  breadcrumbs.value = currentTab.value.breadcrumbs
}

// 处理文件节点选择
async function handleNodeSelection(filePath) {
  const node = findNodeByPath(treeData.value, filePath)
  if (!node) return

  // 只允许打开指定后缀的文件
  const fileName = window.electron.path.basename(node.name)
  const isTextFile = await checkIfTextFile(node.path)
  if (!isTextFile && !allowedFileName.includes(fileName)) {
    store.dispatch('snackbar/showSnackbar', {
      message: '该文件类型不支持预览',
      type: 'warning'
    })
    return
  }
  await loadFileByType(node.path)
  const breadcrumbPath = buildBreadcrumb(node.path)
  addOrSwitchTab({
    path: node.path,
    name: node.name,
    breadcrumbs: breadcrumbPath
  })

  // 如果是代码文件，加载代码索引和 AI 描述
  if (isCodeFile.value && node.path) {
    loadCodeIndex(node.path)
    debouncedLoadFileAiDescription(node.path)
  }
}

// 递归搜索文件和文件夹
// eslint-disable-next-line no-unused-vars
async function searchFileAndFolders(dir, query, maxDepth = 100, currentDepth = 0) {
  let results = []
  if (currentDepth > maxDepth) return results
  try {
    const children = await window.electron.readDirectory(dir)
    for (const child of children) {
      if (child.name.startsWith('.')) continue // 跳过隐藏文件夹
      const fullPath = child.fullPath || child.path || dir + '/' + child.name
      if (child.name.toLowerCase().includes(query.toLowerCase())) {
        results.push({
          path: fullPath,
          name: child.name,
          isDirectory: child.isDirectory
        })
      }
      if (child.isDirectory) {
        // 递归进入子目录
        const subResults = await searchFileAndFolders(fullPath, query, maxDepth, currentDepth + 1)
        results = results.concat(subResults)
      }
    }
  } catch {
    // 权限或其他错误跳过
  }
  return results
}
function findNodeByPath(nodes, targetPath) {
  for (const node of nodes) {
    if (node.path === targetPath) return node
    if (node.children) {
      const found = findNodeByPath(node.children, targetPath)
      if (found) return found
    }
  }
  return null
}

function buildBreadcrumb(fullPath) {
  const parts = fullPath.split(window.electron.path.sep).filter((p) => p)
  let currentPath = ''
  return parts.map((part, index) => {
    currentPath += (index ? window.electron.path.sep : '') + part
    return { text: part, path: currentPath }
  })
}

function navigateTo(targetPath) {
  const node = findNodeByPath(treeData.value, targetPath)
  if (node) {
    openNodes.value = [targetPath]
    nextTick(() => {
      handleNodeSelection(targetPath)
    })
  }
}

function selectTab(tab) {
  addOrSwitchTab({
    path: tab.path,
    name: tab.name,
    breadcrumbs: tab.breadcrumbs
  })
  loadFileByType(tab.path)

  // 如果是代码文件，加载代码索引和 AI 描述
  if (isCodeFile.value && tab.path) {
    loadCodeIndex(tab.path)
    debouncedLoadFileAiDescription(tab.path)
  }
}

function removeTab(index) {
  if (activeTab.value === index) {
    activeTab.value = index > 0 ? index - 1 : tabs.value.length > 1 ? 0 : null
  }
  tabs.value.splice(index, 1)
  fileContent.value = ''
}

// eslint-disable-next-line no-unused-vars
function highlightCode(code, extension) {
  const language = extension ? extension.slice(1) : ''
  const validLang = hljs.getLanguage(language) ? language : 'plaintext'
  return hljs.highlight(code, { language: validLang }).value
}

function renderMarkdown(content) {
  const rendered = md.render(content)
  // 渲染完成后处理本地图片
  nextTick(() => {
    processLocalImages()
  })
  return rendered
}

// 处理本地图片加载
async function processLocalImages() {
  try {
    // 获取当前文件所在目录
    // const path = window.electron.path
    const currentFilePath = getActiveFilePath()
    if (!currentFilePath) return

    const markdownDir = window.electron.path.dirname(currentFilePath)

    // 查找所有标记为本地图片的元素
    await nextTick()

    // 使用setTimeout确保DOM已更新
    setTimeout(async () => {
      const localImages = document.querySelectorAll(
        'img[data-original-src].local-image-placeholder'
      )

      for (const img of localImages) {
        try {
          const originalSrc = img.getAttribute('data-original-src')
          if (!originalSrc) continue

          // 解析相对路径为绝对路径
          let imagePath
          if (window.electron.path.isAbsolute(originalSrc)) {
            imagePath = originalSrc
          } else {
            imagePath = window.electron.path.resolve(markdownDir, originalSrc)
          }

          console.log('加载本地图片:', imagePath)

          // 使用readImageBlob读取图片并转换为base64
          const imageDataUrl = await window.electron.readImageBlob(imagePath)

          if (imageDataUrl) {
            img.src = imageDataUrl
            img.removeAttribute('data-original-src')
            img.classList.remove('local-image-placeholder')
            console.log('本地图片加载成功:', originalSrc)
          } else {
            // 图片加载失败，显示占位符
            img.alt = `图片加载失败: ${originalSrc}`
            img.classList.add('local-image-error')
            console.warn('本地图片加载失败:', originalSrc)
          }
        } catch (error) {
          console.error('处理本地图片时出错:', error)
          img.alt = `图片加载出错: ${img.getAttribute('data-original-src')}`
          img.classList.add('local-image-error')
        }
      }
    }, 100)
  } catch (error) {
    console.error('处理本地图片时出错:', error)
  }
}

function convertBuffer(buffer) {
  if (buffer instanceof ArrayBuffer) return buffer
  if (buffer instanceof Uint8Array) return buffer.buffer
  if (buffer && buffer.data && Array.isArray(buffer.data)) return new Uint8Array(buffer.data).buffer
  if (buffer && buffer.buffer) {
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
  }
  return buffer
}

async function renderDocx(buffer) {
  try {
    const result = await mammoth.convertToHtml({ arrayBuffer: buffer })
    return result.value
  } catch (error) {
    console.error('DOCX 渲染失败：', error)
    return `<p>DOCX 渲染失败：${error.message}</p>`
  }
}

function renderXlsx(buffer) {
  try {
    const data = new Uint8Array(buffer)
    const workbook = XLSX.read(data, { type: 'array' })
    const firstSheetName = workbook.SheetNames[0]
    const worksheet = workbook.Sheets[firstSheetName]
    return XLSX.utils.sheet_to_html(worksheet)
  } catch (error) {
    console.error('XLSX 渲染失败：', error)
    return `<p>XLSX 渲染失败：${error.message}</p>`
  }
}

async function expandToPath(targetPath) {
  if (!targetPath || !treeData.value?.length) return
  const rootNode = treeData.value[0]
  if (!targetPath.startsWith(rootNode.path)) return

  const relativePath = window.electron.path.relative(rootNode.path, targetPath)
  const segments = relativePath ? relativePath.split(window.electron.path.sep).filter(Boolean) : []
  let currentNode = rootNode
  const openPaths = [rootNode.path]

  for (const segment of segments) {
    if (!currentNode?.children?.length) return
    const child = currentNode.children.find((c) => c.name === segment)
    if (!child) return
    openPaths.push(child.path)
    currentNode = child
  }

  openNodes.value = openPaths

  nextTick(() => {
    const targetId = 'node-' + currentNode.path.replace(/[^a-zA-Z0-9]/g, '-')
    document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  })

  handleNodeSelection([currentNode.path])
}

/**
 * 自动展开目录树到指定路径
 * @param {string} targetPath - 要展开到的目标路径
 * @param {boolean} selectNode - 是否选中该节点，默认为true
 * @returns {Promise<void>}
 */
async function autoExpandPath(targetPath, selectNode = true) {
  console.log('自动展开目录树到路径:', targetPath, treeData.value)

  if (!targetPath || !treeData.value || treeData.value.length === 0) {
    console.warn('无法展开路径: 目标路径为空或目录树未加载')
    return
  }

  // 查找路径对应的节点
  const node = findNodeByPath(treeData.value, targetPath)
  if (!node) {
    console.warn('无法找到路径对应的节点:', targetPath)
    return
  }

  // 构建路径层级
  const pathSegments = []
  let currentPath = targetPath

  // 递归构建父路径数组
  while (currentPath) {
    const parentPath = window.electron.path.dirname(currentPath)
    // 如果到达根路径或者父路径与当前路径相同，则结束
    if (parentPath === currentPath) break

    pathSegments.unshift(currentPath)
    currentPath = parentPath

    // 如果到达根目录，也添加到路径中
    if (treeData.value.some((node) => node.path === parentPath)) {
      pathSegments.unshift(parentPath)
      break
    }
  }

  // 更新展开节点数组
  openNodes.value = [...new Set([...openNodes.value, ...pathSegments])]

  // 等待DOM更新后滚动到节点并选中
  nextTick(() => {
    // 尝试滚动到节点
    const targetId = 'node-' + targetPath.replace(/[^a-zA-Z0-9]/g, '-')
    const targetEl = document.getElementById(targetId)
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }

    // 如果需要选中节点
    if (selectNode) {
      handleNodeSelection([targetPath])
    }
  })

  return node
}

async function openOutside(breadcrumbsArray, shouldFile) {
  if ((!breadcrumbsArray || breadcrumbsArray.length === 0) && !shouldFile) {
    store.dispatch('snackbar/showSnackbar', {
      message: '请先预览一个文件',
      type: 'error'
    })
    return
  }
  let url = breadcrumbsArray[breadcrumbsArray.length - 1].path
  if (url !== null) {
    const isFile = await isFilePath(url, null, allowedFileName, findNodeByPath, treeData.value)
    // 只有在非 Windows 上才加 " / "
    const platform = await window.electron.platform
    if (platform !== 'win32') {
      url = '/' + url
    }
    const targetPath = shouldFile ? (isFile ? window.electron.path.dirname(url) : url) : url
    await window.electron
      .checkPathExists(targetPath)
      .then(async (exists) => {
        if (exists) {
          if (!shouldFile) {
            // const ext = path.extname(targetPath).toLowerCase()
            // const mapping = customAppMapping[ext]
            // if (mapping) {
            //   const platform = await window.electron.platform
            //   const appName = mapping[platform]
            //   if (appName) {
            //     try {
            //       const appPath = await getAppPath(appName)
            //       await window.electron.openPathWithApp(targetPath, appPath).then((error) => {
            //         if (error) {
            //           store.dispatch('snackbar/showSnackbar', {
            //             message: `打开文件失败: ${error}`,
            //             type: 'error'
            //           })
            //         }
            //       })
            //       return
            //     } catch (error) {
            //       console.error('未找到应用程序:', appName, error)
            //     }
            //   }
            // }
          }
          await window.electron.shell.openPath(targetPath).then((error) => {
            if (error) {
              store.dispatch('snackbar/showSnackbar', {
                message: `打开文件失败: ${error}`,
                type: 'error'
              })
            }
          })
        } else {
          store.dispatch('snackbar/showSnackbar', {
            message: `路径不存在: ${targetPath}`,
            type: 'error'
          })
        }
      })
      .catch((err) => {
        store.dispatch('snackbar/showSnackbar', {
          message: `路径验证失败: ${err.message}`,
          type: 'error'
        })
      })
  }
}

const MAX_NODES = 40000
const MAX_DEPTH = 18
let builtNodes = 0

// 使用广度优先遍历构建目录树，带节点数量与深度守卫，避免大仓库阻塞
async function getDirectoryTree(targetPath) {
  if (builtNodes > MAX_NODES) return []

  const queue = []
  const rootChildren = []

  queue.push({
    path: targetPath,
    depth: 0,
    children: rootChildren
  })

  while (queue.length && builtNodes <= MAX_NODES) {
    const current = queue.shift()
    if (!current) break

    if (current.depth > MAX_DEPTH) {
      console.debug('[DirectoryTree] 深度超限，跳过子目录', current.path)
      continue
    }

    let entries
    try {
      entries = await window.electron.readDirectory(current.path)
    } catch (error) {
      console.warn('[DirectoryTree] 读取目录失败', current.path, error)
      continue
    }

    const filtered = entries.filter((child) => !child.name.startsWith('.'))
    const directories = filtered.filter((child) => child.isDirectory)
    const files = filtered.filter((child) => !child.isDirectory)

    for (const dir of directories) {
      if (builtNodes >= MAX_NODES) break
      const childNode = {
        name: dir.name,
        path: dir.fullPath,
        isDirectory: true,
        children: []
      }
      current.children.push(childNode)
      builtNodes++

      if (current.depth + 1 <= MAX_DEPTH && builtNodes < MAX_NODES) {
        queue.push({
          path: dir.fullPath,
          depth: current.depth + 1,
          children: childNode.children
        })
      }
    }

    for (const file of files) {
      if (builtNodes >= MAX_NODES) break
      current.children.push({
        name: file.name,
        path: file.fullPath,
        isDirectory: false,
        children: undefined
      })
      builtNodes++
    }
  }

  if (builtNodes >= MAX_NODES) {
    console.warn('[DirectoryTree] 达到节点上限，已提前停止构建', builtNodes)
  }

  return rootChildren
}

// 重置目录树：仅在用户选定路径后调用
async function resetTree(newPath) {
  console.log('[DEBUG] resetTree 开始执行，路径:', newPath)
  const targetPath = (await isFilePath(
    newPath,
    null,
    allowedFileName,
    findNodeByPath,
    treeData.value
  ))
    ? window.electron.path.dirname(newPath)
    : newPath
  console.log('[DEBUG] 目标路径确定为:', targetPath)
  try {
    builtNodes = 0
    const children = await getDirectoryTree(targetPath)
    console.log('[DEBUG] 获取到子目录数量:', children?.length || 0)
    treeData.value = [
      {
        name: window.electron.path.basename(targetPath),
        path: targetPath,
        isDirectory: true,
        children: children
      }
    ]
    // 默认展开前两层目录：根目录 + 所有一级子目录
    const level1DirPaths = (children || []).filter((c) => c.isDirectory).map((c) => c.path)
    console.log('[DEBUG] 一级子目录路径:', level1DirPaths)
    openNodes.value = Array.from(new Set([targetPath, ...level1DirPaths]))
    console.log('[DEBUG] 设置展开节点:', openNodes.value)
  } catch (e) {
    console.error('路径加载失败:', e)
  }
}
async function loadPathSuggestions() {
  await listRepos()
    .then((response) => {
      if (!response.data || !Array.isArray(response.data)) {
        return
      }
      // 按id降序排序
      const sortedData = [...response.data].sort((a, b) => b.id - a.id)

      pathSuggestions.value = sortedData.map((repo) => ({
        id: repo.id,
        value: repo.local_path,
        // 如果desc为空则只显示name，否则显示desc(name)
        title: repo.desc ? `${omit(repo.desc, 40)}(${repo.name})` : repo.name,
        repo_url: repo.local_path,
        branch: repo.branch,
        local_path: repo.local_path,
        username: repo.username,
        password: repo.password,
        name: repo.name,
        desc: repo.desc
      }))
    })
    .catch((err) => {
      console.error('获取仓库数据失败:', err)
    })
}
// ---------- 仓库拉取进度条 ----------
function startProgressSimulation(title = '正在拉取代码') {
  progress.value = 0
  progressTitle.value = title
  progressMessage.value = '正在初始化…'
  progressDialog.value = true

  if (progressTimer) clearInterval(progressTimer)
  progressTimer = setInterval(() => {
    if (progress.value < 90) {
      const inc = (90 - progress.value) / 10
      progress.value += Math.max(0.5, inc)
      progressMessage.value =
        progress.value < 30 ? '准备数据…' : progress.value < 60 ? '同步文件…' : '即将完成，请稍候…'
    }
  }, 200)
}

function completeProgress(success = true) {
  if (progressTimer) {
    clearInterval(progressTimer)
    progressTimer = null
  }
  if (success) {
    progress.value = 100
    progressMessage.value = '拉取完成！'
    setTimeout(() => {
      progressDialog.value = false
      progress.value = 0
    }, 800)
  } else {
    progressDialog.value = false
    progress.value = 0
  }
}

async function pull() {
  if (!pathSuggestions.value.length) return

  // ① 启动进度模拟
  startProgressSimulation()

  // ② 真正执行 pullRepo
  try {
    var repos = pathSuggestions.value
    for (const repo of repos) {
      if (newRootPath.value === repo.value) {
        console.log('拉取仓库：', repo)
        await pullRepo(repo)
      }
    }

    // ③ 成功：收尾
    completeProgress(true)
    store.dispatch('snackbar/showSnackbar', {
      message: '代码拉取成功',
      type: 'success'
    })

    await initializePage()
  } catch (err) {
    console.error('拉取失败:', err)
    completeProgress(false)
    const errorMsg =
      err.response?.data || err.message || (newRootPath.value ? '更新仓库失败' : '新增仓库失败')
    store.dispatch('snackbar/showSnackbar', {
      message: `拉取失败：${errorMsg}`,
      type: 'error'
    })
  }
}

// 预览仓库内容，使用 Vue Router 进行跳转
// eslint-disable-next-line no-unused-vars
const previewIde = (path) => {
  if (path) {
    // Main 只接受闭合 route ID，由主进程构造内部位置。
    window.electron.openNewWindowIDE('ide')
  } else {
    alert('请先打开一个仓库')
  }
}

// 在IDE中打开当前文件或目录

// const openInIDE = async (filePath) => {
//   // 如果没有指定文件路径，则使用当前选中的文件或目录
//   const pathToOpen = filePath || (currentTab.value ? currentTab.value.path : newRootPath.value)

//   if (!pathToOpen) {
//     store.dispatch('snackbar/showSnackbar', {
//       message: '请先选择一个文件或目录',
//       type: 'warning'
//     })
//     return
//   }

//   // 构建路由参数
//   // rootDir 应该始终是文件树的根目录，即 newRootPath.value
//   let rootDir = newRootPath.value
//   // 如果rootDir是文件，则使用其所在的目录
//   if (await isFilePath(rootDir, null, allowedFileName, findNodeByPath, treeData.value)) {
//     rootDir = window.electron.path.dirname(rootDir)
//   }
//   console.log('openInIDE:', encodeURIComponent(pathToOpen), encodeURIComponent(rootDir))
//   // 构建带参数的URL
//   const url = `${window.location.origin}/#/ide/${encodeURIComponent(pathToOpen)}?rootPath=${encodeURIComponent(rootDir)}`

//   // 调用主进程打开新窗口，并传递URL参数
//   window.electron.openNewWindowIDE(url)
// }

watch(
  () => props.localPath,
  (newPath) => {
    // 清空文件内容和预览区域，防止切换目录时残留上次的内容
    fileContent.value = ''
    renderedDocx.value = ''
    renderedXlsx.value = ''
    selectedFileUrl.value = ''
    selectedFileName.value = ''
    selectedFilePath.value = ''
    updateIsCodeFile() // 更新代码文件状态

    if (newPath) {
      console.log('Loading file:', newPath)
      // 重置标签页和其他状态
      tabs.value = []
      activeTab.value = null

      initialize(newPath).finally(() => {
        loading.value = false
      })
    }
  }
)
watch(activeTab, (newIndex) => {
  if (tabs.value[newIndex]) {
    restoreState(tabs.value[newIndex])
    console.log('Restored state for:', tabs.value[newIndex].path)
    if (tabs.value[newIndex].path) {
      console.log('Loading code index for:', tabs.value[newIndex].path)
      loadCodeIndex(tabs.value[newIndex].path)
      // 同时加载 AI 描述
      debouncedLoadFileAiDescription(tabs.value[newIndex].path)
    }
  }
})

// 监听 newRootPath 变化，更新标签页标题
watch(newRootPath, (newPath) => {
  if (newPath) {
    // 调用原有的onPathSelectionChanged逻辑
    onPathSelectionChanged(newPath)
  } else {
    // 如果路径被清空，也需要调用onPathSelectionChanged
    onPathSelectionChanged(null)
  }
})
// Filter tree data based on search query
const filterTree = async () => {
  if (!searchQuery.value || searchQuery.value.trim() === '') {
    filteredTreeData.value = treeData.value
    // 清空搜索时重置展开状态
    openNodes.value = []
    searchConfig.value.isSearching = false
    searchConfig.value.searchProgress = 0
    return
  }

  const query = searchQuery.value.toLowerCase()
  const expandedPaths = new Set()
  let resultCount = 0
  searchConfig.value.isSearching = true
  searchConfig.value.searchProgress = 0

  const filter = async (nodes, query, depth = 0) => {
    if (!nodes || depth > searchConfig.value.maxDepth) return []
    if (resultCount >= searchConfig.value.maxResults) return []

    const results = []

    for (const node of nodes) {
      if (resultCount >= searchConfig.value.maxResults) break

      // Check if current node matches
      const matches = node.name.toLowerCase().includes(query)

      if (matches) {
        resultCount++
        results.push(node)
      }

      // If it has children, recursively filter them
      if (node.children && node.children.length > 0) {
        const filteredChildren = await filter(node.children, query, depth + 1)

        // 如果当前节点匹配或有匹配的子节点，添加到展开列表
        if (matches || filteredChildren.length > 0) {
          expandedPaths.add(node.path)
          // 为搜索到的文件夹添加可展开标记
          if (node.isDirectory) {
            node.hasSearchResults = true
            node.searchExpandable = true
          }
        }

        node.children = filteredChildren

        // Include this node if it matches or has matching children
        if (matches || filteredChildren.length > 0) {
          if (!matches) {
            results.push(node)
          }
        }
      }

      // 更新搜索进度
      searchConfig.value.searchProgress = Math.min(
        100,
        (resultCount / searchConfig.value.maxResults) * 100
      )

      // 如果结果数量达到限制，停止搜索
      if (resultCount >= searchConfig.value.maxResults) {
        break
      }
    }

    return results
  }

  try {
    // Create a deep copy of the tree data to avoid modifying the original
    const clonedData = JSON.parse(JSON.stringify(treeData.value))
    filteredTreeData.value = await filter(clonedData, query)

    // 自动展开所有匹配的路径
    openNodes.value = Array.from(expandedPaths)

    console.log(
      '[Search] 搜索完成，结果数量:',
      resultCount,
      '展开节点数量:',
      openNodes.value.length
    )
  } catch (error) {
    console.error('[Search] 搜索出错:', error)
  } finally {
    searchConfig.value.isSearching = false
    searchConfig.value.searchProgress = 100
  }
}

/**
 * 根据输入的路径自动展开目录树
 * 这是一个示例方法，展示如何使用autoExpandPath
 * @param {string} inputPath - 要展开到的路径
 */
// eslint-disable-next-line no-unused-vars
function expandToInputPath(inputPath) {
  if (!inputPath) return

  // 确保路径格式正确
  const normalizedPath = window.electron.path.normalize(inputPath)
  console.log('尝试展开到路径:', normalizedPath)

  // 调用自动展开方法
  autoExpandPath(normalizedPath, true).then((node) => {
    if (node) {
      console.log('成功展开到路径:', normalizedPath)
    } else {
      console.warn('无法展开到路径:', normalizedPath)
    }
  })
}

// Handle node click event
const handleNodeClick = (data) => {
  console.log('handleNodeClick:', data)
  if (!data.isDirectory) {
    // For files, load the file content
    handleNodeSelection(data.path)
  }
}

// Handle node expand event
const handleNodeExpand = (data) => {
  console.log('[DEBUG] 节点展开事件:', data.path)
  // 只保留核心功能：将展开节点添加到openNodes数组中
  if (!openNodes.value.includes(data.path)) {
    openNodes.value.push(data.path)
    console.log('[DEBUG] 添加到展开列表:', data.path)
  }
  // 已删除冗余的日志输出和注释，目录树现在一次性加载完成，不需要额外处理
}

// Handle node collapse event
const handleNodeCollapse = (data) => {
  console.log('[DEBUG] 节点折叠事件:', data.path)
  // 移除当前被折叠的节点
  const index = openNodes.value.indexOf(data.path)
  if (index !== -1) {
    openNodes.value.splice(index, 1)
    console.log('[DEBUG] 从展开列表移除:', data.path)
  }

  // 同时移除所有子节点的路径
  if (data.children && data.children.length > 0) {
    removeChildrenFromOpenNodes(data)
  }
}

// 递归移除所有子节点的路径
function removeChildrenFromOpenNodes(node) {
  if (!node.children) return

  for (const child of node.children) {
    const childIndex = openNodes.value.indexOf(child.path)
    if (childIndex !== -1) {
      openNodes.value.splice(childIndex, 1)
    }

    // 递归移除更深层级的子节点
    if (child.children && child.children.length > 0) {
      removeChildrenFromOpenNodes(child)
    }
  }
}

// 处理节点右键菜单事件
const handleNodeContextMenu = (event, data) => {
  // 阻止默认右键菜单
  event.preventDefault()
  console.log('[节点右键菜单]', data.path)

  // 显示右键菜单
  const menuType = data.isDirectory ? 'folder' : 'file'
  showContextMenu(event, menuType, { path: data.path, name: data.name })
}

// 处理搜索结果点击事件
const handleSearchResultClick = async (data, event) => {
  // 如果是搜索到的文件夹，展开/折叠它
  if (data.isDirectory && data.hasSearchResults) {
    event.stopPropagation()

    // 切换展开状态
    if (openNodes.value.includes(data.path)) {
      // 如果已展开，则折叠
      const index = openNodes.value.indexOf(data.path)
      if (index > -1) {
        openNodes.value.splice(index, 1)
      }
      console.log('[Search] 折叠搜索文件夹:', data.path)
    } else {
      // 如果未展开，则展开并加载子内容
      openNodes.value.push(data.path)
      console.log('[Search] 展开搜索文件夹:', data.path)

      // 如果文件夹没有子内容，尝试加载
      if (!data.children || data.children.length === 0) {
        try {
          await loadDirectoryChildren(data)
        } catch (error) {
          console.error('[Search] 加载文件夹子内容失败:', error)
        }
      }
    }

    // 强制刷新树组件
    nextTick(() => {
      // Element Plus Tree 组件通过 default-expanded-keys 属性控制展开状态
      // 不需要手动调用 setExpanded 方法
      console.log('[DEBUG] 节点展开状态已更新:', data.path, openNodes.value.includes(data.path))
    })
  } else {
    // 普通文件或文件夹，使用原有逻辑
    handleNodeClick(data)
  }
}

// 加载目录的子内容
async function loadDirectoryChildren(node) {
  try {
    const children = await window.electron.readDirectory(node.path)
    const childNodes = children.map((child) => ({
      name: child.name,
      path: window.electron.path.join(node.path, child.name),
      isDirectory: child.isDirectory,
      children: child.isDirectory ? [] : undefined
    }))

    // 更新节点数据
    node.children = childNodes

    // 更新过滤后的树数据
    const updateNodeInTree = (nodes) => {
      for (const n of nodes) {
        if (n.path === node.path) {
          n.children = childNodes
          return true
        }
        if (n.children) {
          if (updateNodeInTree(n.children)) {
            return true
          }
        }
      }
      return false
    }

    updateNodeInTree(filteredTreeData.value)

    console.log('[Search] 成功加载文件夹子内容:', node.path, childNodes.length)
  } catch (error) {
    console.error('[Search] 加载文件夹子内容失败:', error)
  }
}

// 全部展开功能
async function expandAllNodes(targetPath) {
  try {
    const allPaths = []

    // 递归加载并收集指定目录下的所有子目录路径
    const collectPathsRecursively = async (nodes, basePath) => {
      console.log('[ExpandAll] 开始收集路径，basePath:', basePath, 'nodes数量:', nodes.length)

      for (const node of nodes) {
        if (node.isDirectory) {
          console.log('[ExpandAll] 检查目录:', node.path, 'basePath:', basePath)

          // 判断是否应该处理这个目录
          let shouldProcess = false
          if (basePath === '') {
            // 根目录展开，处理所有目录
            shouldProcess = true
          } else if (node.path === basePath) {
            // 目标目录本身
            shouldProcess = true
          } else if (node.path.startsWith(basePath + '/')) {
            // 目标目录的子目录
            shouldProcess = true
          }

          console.log('[ExpandAll] 是否处理目录:', node.path, shouldProcess)

          if (shouldProcess) {
            allPaths.push(node.path)
            console.log('[ExpandAll] 添加路径到展开列表:', node.path)

            // 如果子目录还没有加载内容，先加载
            if (!node.children || node.children.length === 0) {
              try {
                console.log('[ExpandAll] 开始加载子目录内容:', node.path)
                const children = await window.electron.readDirectory(node.path)
                const childNodes = children.map((child) => ({
                  name: child.name,
                  path: window.electron.path.join(node.path, child.name),
                  isDirectory: child.isDirectory,
                  children: child.isDirectory ? [] : undefined
                }))

                // 更新节点数据
                node.children = childNodes

                // 更新过滤后的树数据
                const updateNodeInTree = (treeNodes) => {
                  for (const n of treeNodes) {
                    if (n.path === node.path) {
                      n.children = childNodes
                      return true
                    }
                    if (n.children) {
                      if (updateNodeInTree(n.children)) {
                        return true
                      }
                    }
                  }
                  return false
                }

                updateNodeInTree(filteredTreeData.value)

                console.log('[ExpandAll] 成功加载子目录:', node.path, childNodes.length)
              } catch (error) {
                console.error('[ExpandAll] 加载子目录失败:', node.path, error)
              }
            }

            // 递归处理子目录
            if (node.children && node.children.length > 0) {
              console.log(
                '[ExpandAll] 递归处理子目录:',
                node.path,
                '子目录数量:',
                node.children.length
              )
              await collectPathsRecursively(node.children, basePath)
            }
          }
        }
      }
    }

    // 使用原始树数据而不是过滤后的数据
    const treeDataToUse = searchQuery.value ? treeData.value : filteredTreeData.value

    // 如果指定了目标路径，只展开该目录下的子目录
    if (targetPath) {
      console.log('[ExpandAll] 目标路径:', targetPath)

      // 先确保目标目录本身被展开
      if (!openNodes.value.includes(targetPath)) {
        openNodes.value.push(targetPath)
      }

      // 找到目标目录在树数据中的位置
      const findTargetNode = (nodes, targetPath) => {
        for (const node of nodes) {
          if (node.path === targetPath) {
            return node
          }
          if (node.children) {
            const found = findTargetNode(node.children, targetPath)
            if (found) return found
          }
        }
        return null
      }

      const targetNode = findTargetNode(treeDataToUse, targetPath)
      if (targetNode) {
        console.log('[ExpandAll] 找到目标目录:', targetNode.path)
        // 从目标目录开始递归收集路径
        await collectPathsRecursively([targetNode], targetPath)
      } else {
        console.warn('[ExpandAll] 未找到目标目录:', targetPath)
        // 如果找不到目标目录，尝试从根节点开始查找
        await collectPathsRecursively(treeDataToUse, targetPath)
      }
    } else {
      // 如果没有指定目标路径，展开所有目录
      await collectPathsRecursively(treeDataToUse, '')
    }

    // 设置所有路径为展开状态
    openNodes.value = [...new Set([...openNodes.value, ...allPaths])]

    // 强制重新渲染树组件
    treeKey.value++

    const message = targetPath
      ? `已展开 ${allPaths.length} 个子目录`
      : `已展开 ${allPaths.length} 个目录`

    store.dispatch('snackbar/showSnackbar', {
      message,
      type: 'success'
    })

    console.log('[ExpandAll] 展开目录:', allPaths.length, '目标路径:', targetPath)
  } catch (error) {
    console.error('[ExpandAll] 展开失败:', error)
    store.dispatch('snackbar/showSnackbar', {
      message: '展开失败',
      type: 'error'
    })
  }
}

// 全部折叠功能
async function collapseAllNodes(targetPath) {
  try {
    // 先保存当前展开的节点
    const currentExpandedKeys = [...openNodes.value]
    let pathsToCollapse = []

    if (targetPath) {
      // 只折叠指定目录下的子目录
      pathsToCollapse = currentExpandedKeys.filter(
        (path) => path !== targetPath && path.startsWith(targetPath + '/')
      )
      // 保留目标目录本身和其他不相关的目录
      openNodes.value = currentExpandedKeys.filter(
        (path) => path === targetPath || !path.startsWith(targetPath + '/')
      )
    } else {
      // 折叠所有目录
      pathsToCollapse = currentExpandedKeys
      openNodes.value = []
    }

    // 强制重新渲染树组件
    treeKey.value++

    const message = targetPath ? `已折叠 ${pathsToCollapse.length} 个子目录` : '已折叠所有目录'

    store.dispatch('snackbar/showSnackbar', {
      message,
      type: 'success'
    })

    console.log('[CollapseAll] 折叠目录:', pathsToCollapse.length, '目标路径:', targetPath)
  } catch (error) {
    console.error('[CollapseAll] 折叠失败:', error)
    store.dispatch('snackbar/showSnackbar', {
      message: '折叠失败',
      type: 'error'
    })
  }
}

// 文件夹统计功能
async function showFolderStatistics(folderPath) {
  try {
    store.dispatch('snackbar/showSnackbar', {
      message: '正在统计文件夹信息...',
      type: 'info'
    })

    const stats = {
      totalFiles: 0,
      totalDirectories: 0,
      totalFunctions: 0,
      totalLines: 0,
      fileTypes: {},
      importantFiles: [],
      lastModified: null
    }

    // 递归统计文件夹信息
    const countFolderContents = async (dirPath, depth = 0) => {
      if (depth > 10) return // 防止无限递归

      try {
        const children = await window.electron.readDirectory(dirPath)

        for (const child of children) {
          const fullPath = window.electron.path.join(dirPath, child.name)

          if (child.isDirectory) {
            stats.totalDirectories++
            await countFolderContents(fullPath, depth + 1)
          } else {
            stats.totalFiles++

            // 统计文件类型
            const ext = window.electron.path.extname(child.name).toLowerCase()
            stats.fileTypes[ext] = (stats.fileTypes[ext] || 0) + 1

            // 统计代码行数（仅对文本文件）
            try {
              const content = await window.electron.readFile(fullPath, 'utf8')
              const lines = content.split('\n').length
              stats.totalLines += lines

              // 判断重要文件（基于文件名和内容）
              if (isImportantFile(child.name, content)) {
                stats.importantFiles.push({
                  name: child.name,
                  path: fullPath,
                  lines: lines,
                  reason: getImportanceReason(child.name, content)
                })
              }
            } catch {
              // 忽略无法读取的文件
            }

            // 更新最后修改时间
            if (child.mtime && (!stats.lastModified || child.mtime > stats.lastModified)) {
              stats.lastModified = child.mtime
            }
          }
        }
      } catch (error) {
        console.warn('[Stats] 无法访问目录:', dirPath, error)
      }
    }

    await countFolderContents(folderPath)

    // 获取函数统计（如果支持）
    try {
      const response = await checkIndexApi(newRootPath.value, folderPath)
      if (response.data && response.data.functions) {
        const functions = response.data.functions
        if (Array.isArray(functions)) {
          stats.totalFunctions = functions.length
        } else if (typeof functions === 'object') {
          stats.totalFunctions = Object.values(functions).flat().length
        }
      }
    } catch (error) {
      console.warn('[Stats] 无法获取函数统计:', error)
    }

    // 显示统计结果
    const statsMessage = `
文件夹统计结果：
📁 目录数量: ${stats.totalDirectories}
📄 文件数量: ${stats.totalFiles}
🔧 函数数量: ${stats.totalFunctions}
📝 总行数: ${stats.totalLines.toLocaleString()}
📅 最后修改: ${stats.lastModified ? new Date(stats.lastModified).toLocaleString() : '未知'}

文件类型分布：
${Object.entries(stats.fileTypes)
  .sort(([, a], [, b]) => b - a)
  .slice(0, 10)
  .map(([ext, count]) => `${ext || '无扩展名'}: ${count}`)
  .join('\n')}

${
  stats.importantFiles.length > 0
    ? `\n重要文件 (${stats.importantFiles.length}):\n${stats.importantFiles
        .slice(0, 5)
        .map((f) => `• ${f.name} (${f.reason})`)
        .join('\n')}`
    : ''
}
    `.trim()

    // 复制到剪贴板
    await navigator.clipboard.writeText(statsMessage)

    store.dispatch('snackbar/showSnackbar', {
      message: `统计完成！结果已复制到剪贴板\n目录: ${stats.totalDirectories}, 文件: ${stats.totalFiles}, 函数: ${stats.totalFunctions}`,
      type: 'success',
      timeout: 5000
    })

    console.log('[Stats] 文件夹统计完成:', stats)
  } catch (error) {
    console.error('[Stats] 统计失败:', error)
    store.dispatch('snackbar/showSnackbar', {
      message: '统计失败: ' + error.message,
      type: 'error'
    })
  }
}

// 判断重要文件
function isImportantFile(fileName, content) {
  const importantPatterns = [
    /package\.json$/i,
    /readme\.md$/i,
    /\.config\.(js|ts|json)$/i,
    /\.env$/i,
    /dockerfile$/i,
    /makefile$/i,
    /\.gitignore$/i,
    /\.eslintrc/i,
    /\.prettierrc/i,
    /tsconfig\.json$/i,
    /webpack\.config/i,
    /vite\.config/i,
    /\.lock$/i
  ]

  // 检查文件名模式
  if (importantPatterns.some((pattern) => pattern.test(fileName))) {
    return true
  }

  // 检查文件内容关键词
  const importantKeywords = [
    'main',
    'index',
    'app',
    'server',
    'client',
    'config',
    'setup',
    'init',
    'bootstrap',
    'entry',
    'entrypoint',
    'start'
  ]

  const lowerContent = content.toLowerCase()
  return importantKeywords.some(
    (keyword) => lowerContent.includes(keyword) && content.length < 10000 // 避免大文件误判
  )
}

// 获取重要性原因
function getImportanceReason(fileName, content) {
  if (/package\.json$/i.test(fileName)) return '项目配置'
  if (/readme\.md$/i.test(fileName)) return '项目文档'
  if (/\.config\./i.test(fileName)) return '配置文件'
  if (/\.env$/i.test(fileName)) return '环境配置'
  if (/dockerfile$/i.test(fileName)) return '容器配置'
  if (/makefile$/i.test(fileName)) return '构建配置'
  if (/\.gitignore$/i.test(fileName)) return 'Git配置'
  if (/\.lock$/i.test(fileName)) return '依赖锁定'

  const lowerContent = content.toLowerCase()
  if (lowerContent.includes('main') || lowerContent.includes('index')) return '入口文件'
  if (lowerContent.includes('config')) return '配置文件'
  if (lowerContent.includes('setup') || lowerContent.includes('init')) return '初始化文件'

  return '重要文件'
}

// 切换 AI 描述展开/折叠
function toggleAiDescription() {
  aiDescriptionExpanded.value = !aiDescriptionExpanded.value
}

// Initialize filteredTreeData with the original treeData
watch(
  treeData,
  (newVal) => {
    console.log('[DEBUG] treeData 变化，新数据长度:', newVal?.length || 0)
    filteredTreeData.value = newVal
    console.log('[DEBUG] filteredTreeData 设置完成，当前 openNodes:', openNodes.value)

    // 强制刷新 el-tree 展开状态
    nextTick(() => {
      console.log('[DEBUG] nextTick 中检查 treeRef:', treeRef.value)
      if (treeRef.value && openNodes.value.length > 0) {
        console.log('[DEBUG] 展开节点列表:', openNodes.value)
        // Element Plus Tree 组件通过 default-expanded-keys 属性控制展开状态
        // 不需要手动调用 setExpanded 方法
        console.log('[DEBUG] 展开状态已通过 default-expanded-keys 设置')
      }
    })

    // 当目录树加载完成后，自动查找并选择指定路径的节点
    if (newVal && newVal.length > 0 && props.localPath) {
      console.log('目录树加载完成，自动查找节点:', props.localPath)
      // 使用 nextTick 确保 DOM 已更新
      nextTick(async () => {
        if (isMarkdown(props.localPath)) {
          handleLinkClick(props.localPath)
          return
        }
        // 检查是否是文件路径
        const isFile = await window.electron.isText(props.localPath)

        if (isFile) {
          // 如果是文件，展开到该路径并选择该文件
          console.log('找到文件路径，自动选择:', props.localPath)
          expandToPath(props.localPath)
          handleNodeSelection(props.localPath)
          loadFileByType(props.localPath)
        }
      })
    }
  },
  { immediate: true }
)

// 监听 openNodes 变化
watch(
  openNodes,
  (newVal) => {
    console.log('[DEBUG] openNodes 变化:', newVal)
  },
  { deep: true }
)

// 生命周期挂载时执行初始化
let globalShortcutsCleanup = null

onMounted(async () => {
  if (props.resourceSessionId) {
    loading.value = false
    await loadManagedEntries()
    return
  }
  // 初始化 IndexedDB
  try {
    await fileHistoryDB.init()
    console.log('IndexedDB 初始化成功')
  } catch (error) {
    console.error('IndexedDB 初始化失败:', error)
  }

  initializePage()

  // 设置全局快捷键
  globalShortcutsCleanup = setupGlobalShortcuts()

  // 从localStorage读取侧边栏显示偏好
  const savedLeftPanel = localStorage.getItem('fileBrowser.showLeftPanel')
  const savedRightPanel = localStorage.getItem('fileBrowser.showRightPanel')

  if (savedLeftPanel !== null) {
    showLeftPanel.value = savedLeftPanel === 'true'
  }

  if (savedRightPanel !== null) {
    showRightPanel.value = savedRightPanel === 'true'
  }

  // 添加全局点击事件监听，用于隐藏右键菜单
  document.addEventListener('click', hideContextMenu)

  // 添加全局鼠标移动监听，用于隐藏悬停提示
  document.addEventListener('mousemove', handleGlobalMouseMove)

})

// 组件卸载时清理
onUnmounted(() => {
  cursorListener?.dispose()
  if (props.resourceSessionId) void closeManagedFileSession()
  // 清理定时器
  if (saveHistoryTimer) {
    clearTimeout(saveHistoryTimer)
    saveHistoryTimer = null
  }

  // 清理全局快捷键
  if (globalShortcutsCleanup) {
    globalShortcutsCleanup()
    globalShortcutsCleanup = null
  }

  // 关闭 IndexedDB 连接
  fileHistoryDB.close()

  // 移除事件监听
  document.removeEventListener('click', hideContextMenu)
  document.removeEventListener('mousemove', handleGlobalMouseMove)
  window.removeEventListener('mousemove', onResizing)
  window.removeEventListener('mouseup', stopResizing)
  resetIndexConfirmations()
})

// 组件激活时重新检查主题（解决返回页面时样式不一致的问题）
onActivated(() => {
  // 重新检查并加载正确的主题样式
  checkTheme()
  console.log('[FileBrowser] 组件激活，重新检查主题样式')
})

// 工具函数：将路径转换为Unix格式
const toUnixPath = (path) => {
  return path.replace(/\\/g, '/')
}

// —— 索引与分析功能（从 SpaceLens 迁移）——
const MIN_INDEX_TIME = 1
const MAX_INDEX_TIME = 6

function formatEta(seconds) {
  if (seconds < 60) return `${seconds}秒`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}分${seconds % 60}秒`
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  return `${h}小时${m}分${s}秒`
}

function hideIndexProcess() {
  stopIndexProgressMonitoring()
  indexProgressVisible.value = false
  pendingReportAction.value = null
}

async function cancelIndexProcess() {
  if (!newRootPath.value || !indexProgressData.value.currentFile) return
  await resetIndexApi(
    newRootPath.value,
    window.electron.path.relative(newRootPath.value, indexProgressData.value.currentFile)
  )
  hideIndexProcess()
}

function startIndexProgressMonitoring(targetPath) {
  const checkProgress = async () => {
    try {
      const response = await checkIndexApi(
        newRootPath.value,
        window.electron.path.relative(newRootPath.value, targetPath)
      )
      const { real_file_count, total_file_count, total_function_count } = response.data.data

      const minSeconds = Math.ceil((real_file_count - total_file_count) * MIN_INDEX_TIME)
      const maxSeconds = Math.ceil((real_file_count - total_file_count) * MAX_INDEX_TIME)
      const minTimeFormatted = formatEta(minSeconds)
      const maxTimeFormatted = formatEta(maxSeconds)

      const progress =
        real_file_count > 0 ? Math.round(((total_file_count - 1) / real_file_count) * 100) : 0
      indexProgressData.value.totalFiles = real_file_count
      indexProgressData.value.scannedFiles = total_file_count
      indexProgressData.value.currentFile = targetPath
      indexProgressData.value.remainingFiles = real_file_count - total_file_count
      indexProgressData.value.totalFunctions = total_function_count || 0
      indexProgressData.value.estimatedTime = `${minTimeFormatted}~${maxTimeFormatted}`
      indexProgressData.value.progress = progress
    } catch (e) {
      console.error('检查索引进度失败:', e)
    }
  }
  checkProgress()
  indexProgressTimer = setInterval(checkProgress, 2000)
}

function stopIndexProgressMonitoring() {
  if (indexProgressTimer) {
    clearInterval(indexProgressTimer)
    indexProgressTimer = null
  }
}

async function startIndexProcess4Toolbar(targetPath) {
  try {
    indexProgressVisible.value = true
    startIndexProgressMonitoring(targetPath)
    const response = await listGraph(
      newRootPath.value,
      window.electron.path.relative(newRootPath.value, targetPath)
    )
    if (response && response.data && response.data.code === 0) {
      stopIndexProgressMonitoring()
      indexProgressVisible.value = false

      const checkIndex = await checkIndexApi(
        newRootPath.value,
        window.electron.path.relative(newRootPath.value, targetPath)
      )
      const { total_file_count, total_function_count } = checkIndex.data.data
      let message = `索引状态检查完成\n`
      message += `函数索引量: ${total_function_count}\n`
      message += `总文件数量: ${total_file_count}`

      store.dispatch('snackbar/showSnackbar', {
        message,
        color: 'success',
        timeout: 8000
      })
    } else {
      store.dispatch('snackbar/showSnackbar', {
        message: `${targetPath} 的索引构建失败，错误信息：${response?.data?.message || '未知错误'}`,
        color: 'error'
      })
    }
  } catch (error) {
    console.error('启动索引进程失败:', error)
    stopIndexProgressMonitoring()
    indexProgressVisible.value = false
    store.dispatch('snackbar/showSnackbar', {
      message: '启动索引进程失败',
      color: 'error'
    })
    throw error
  }
}

async function startIndexProcess(targetPath) {
  try {
    indexProgressVisible.value = true
    startIndexProgressMonitoring(targetPath)
    const response = await listGraph(
      newRootPath.value,
      window.electron.path.relative(newRootPath.value, targetPath)
    )
    if (response && response.data && response.data.code === 0) {
      stopIndexProgressMonitoring()
      indexProgressVisible.value = false
      if (pendingReportAction.value) {
        const action = pendingReportAction.value
        pendingReportAction.value = null
        setTimeout(() => action(), 500)
      }
    } else {
      store.dispatch('snackbar/showSnackbar', {
        message: `${targetPath} 的索引构建失败，错误信息：${response?.data?.message || '未知错误'}`,
        color: 'error'
      })
      clearIndexConfirmation(targetPath)
    }
  } catch (error) {
    console.error('启动索引进程失败:', error)
    stopIndexProgressMonitoring()
    indexProgressVisible.value = false
    store.dispatch('snackbar/showSnackbar', {
      message: '启动索引进程失败',
      color: 'error'
    })
    clearIndexConfirmation(targetPath)
    throw error
  }
}

async function checkIndexStatus4Toolbar(targetPath) {
  try {
    const response = await checkIndexApi(
      newRootPath.value,
      window.electron.path.relative(newRootPath.value, targetPath)
    )
    const { real_file_count, total_file_count, total_function_count } = response.data.data
    const unindexedFiles = real_file_count - total_file_count
    if (unindexedFiles > 0) {
      const minSeconds = Math.ceil(unindexedFiles * MIN_INDEX_TIME)
      const maxSeconds = Math.ceil(unindexedFiles * MAX_INDEX_TIME)
      const minTimeFormatted = formatEta(minSeconds)
      const maxTimeFormatted = formatEta(maxSeconds)
      const confirmed = window.confirm(
        `检测到当前路径下有 ${unindexedFiles} 个文件未建立索引，\n` +
          `预计需要 ${minTimeFormatted}-${maxTimeFormatted}进行初始化索引。\n\n` +
          `确认继续吗？`
      )
      if (!confirmed) return false
      await startIndexProcess4Toolbar(targetPath)
      return true
    } else {
      // 使用 Electron 的 showMessageBox 进行二次确认
      const result = await window.electron.showMessageBox({
        type: 'question',
        title: '索引更新确认',
        message: '当前路径已经构建过索引',
        detail: `共索引 ${total_file_count}/${real_file_count} 个文件，共 ${total_function_count} 个函数。\n\n请选择索引更新方式：\n• 清除并重建：删除所有旧索引，重新构建完整索引\n• 增量更新：仅对新增或修改的文件进行索引\n• 取消：不进行任何操作`,
        buttons: ['取消', '增量更新索引', '清除并重建'],
        defaultId: 1,
        cancelId: 0
      })

      if (result.response === 0) {
        console.log('用户取消索引更新操作')
        return false
      }

      // 用户选择增量更新索引
      if (result.response === 1) {
        console.log('用户选择增量更新索引')
        await startIndexProcess4Toolbar(targetPath)
        return true
      }

      // 用户选择清除并重建
      if (result.response === 2) {
        console.log('用户选择清除并重建索引')
        if (window.electron.path.relative(newRootPath.value, targetPath) !== '') {
          console.log(
            `开始清除 ${window.electron.path.relative(newRootPath.value, targetPath)} 的旧索引`
          )
          await deleteIndexSomeApi(
            newRootPath.value,
            window.electron.path.relative(newRootPath.value, targetPath)
          )
          await store.dispatch('snackbar/showSnackbar', {
            message: `已清除 ${window.electron.path.relative(newRootPath.value, targetPath)} 的索引，开始重新索引`,
            color: 'warning'
          })
        }
        await startIndexProcess4Toolbar(targetPath)
        return true
      }

      return false
    }
  } catch (error) {
    console.error('检查索引状态失败:', error)
    return false
  }
}

async function checkIndexStatus(targetPath, onProceed) {
  try {
    const response = await checkIndexApi(
      newRootPath.value,
      window.electron.path.relative(newRootPath.value, targetPath)
    )
    const { real_file_count, total_file_count } = response.data.data
    const unindexedFiles = real_file_count - total_file_count
    if (unindexedFiles > 0) {
      if (hasConfirmedIndex(targetPath)) {
        console.log('[FileBrowser] 已确认过索引构建，跳过重复弹窗')
        return true
      }
      const minSeconds = Math.ceil(unindexedFiles * MIN_INDEX_TIME)
      const maxSeconds = Math.ceil(unindexedFiles * MAX_INDEX_TIME)
      const minTimeFormatted = formatEta(minSeconds)
      const maxTimeFormatted = formatEta(maxSeconds)
      const confirmed = window.confirm(
        `检测到当前路径下有 ${unindexedFiles} 个文件未建立索引，\n` +
          `预计需要 ${minTimeFormatted}-${maxTimeFormatted}进行初始化索引。\n\n` +
          `确认继续吗？`
      )
      if (!confirmed) return false
      markIndexConfirmed(targetPath)
      if (onProceed) {
        pendingReportAction.value = onProceed
      }
      await startIndexProcess(targetPath)
      return false
    }
    clearIndexConfirmation(targetPath)
    return true
  } catch (error) {
    console.error('检查索引状态失败:', error)
    return false
  }
}

async function generateAnalysisReportForPath(targetPath) {
  try {
    if (!newRootPath.value) return
    const selectedItem = pathSuggestions.value.find((item) => item.value === newRootPath.value)
    if (!selectedItem) {
      console.warn('未找到匹配的仓库路径')
      return
    }
    const { indexing, hasFullIndex } = await window.electron.checkMemoryFlashStatus(
      newRootPath.value
    )
    if (indexing) {
      window.alert(`检测到正在对 “${targetPath}” 构建索引，请等待索引构建完成后，再进行分析`)
      return
    }
    if (!hasFullIndex) {
      const indexCheckResult = await checkIndexStatus(targetPath, () =>
        generateAnalysisReportForPath(targetPath)
      )
      if (!indexCheckResult) return
    }
    modalRepoID.value = selectedItem.id?.toString?.() || ''
    modalTargetPath.value = targetPath
    modalScopeText.value = '单点文件集'
    apiType.value = 'deepResearch'
    // 仅单文件强制 wholeCode=true
    const stats = await window.electron.getFileStats(targetPath)
    wholeCode.value = !stats.isDirectory
    count.value = stats.isDirectory ? 0 : 1
    analysisReportDrawerVisible.value = true
    store.dispatch('snackbar/showSnackbar', {
      message: `正在为单点文件集生成代码分析报告，请稍等片刻后在'文件枢纽'中查看...`,
      color: 'info'
    })
  } catch (error) {
    console.error('生成代码分析报告失败:', error)
    store.dispatch('snackbar/showSnackbar', { message: '生成代码分析报告失败', color: 'error' })
  }
}

async function generateFlowchartForPath(targetPath) {
  try {
    if (!newRootPath.value) return
    const selectedItem = pathSuggestions.value.find((item) => item.value === newRootPath.value)
    if (!selectedItem) {
      console.warn('未找到匹配的仓库路径')
      return
    }
    const { indexing, hasFullIndex } = await window.electron.checkMemoryFlashStatus(
      newRootPath.value
    )
    if (indexing) {
      window.alert(`检测到正在对 “${targetPath}” 构建索引，请等待索引构建完成后，再进行分析`)
      return
    }
    if (!hasFullIndex) {
      const shouldProceed = await checkIndexStatus(targetPath, () =>
        generateFlowchartForPath(targetPath)
      )
      if (!shouldProceed) return
    }
    modalRepoID.value = selectedItem.id?.toString?.() || ''
    modalTargetPath.value = targetPath
    modalScopeText.value = '单点文件集'
    apiType.value = 'flowChart'
    // 仅单文件强制 wholeCode=true
    const stats = await window.electron.getFileStats(targetPath)
    wholeCode.value = !stats.isDirectory
    count.value = stats.isDirectory ? 0 : 1
    analysisReportDrawerVisible.value = true
  } catch (error) {
    console.error('生成流程图失败:', error)
    store.dispatch('snackbar/showSnackbar', { message: '生成流程图失败', color: 'error' })
  }
}

// 获取代码索引信息
async function loadCodeIndex(filePath) {
  if (!filePath) {
    console.log('No file path provided')
    codeIndex.value = null
    return
  }

  try {
    await loadPathSuggestions()
    console.log('Loading code index for:', filePath, newRootPath.value, pathSuggestions.value)
    const repoPath = pathSuggestions.value.find((item) => {
      return filePath.includes(item.value)
    }).value
    const response = await checkIndexApi(
      repoPath,
      toUnixPath(window.electron.path.relative(repoPath, filePath))
    )

    if (response && response.data.code === 0) {
      codeIndex.value = response.data.data
      console.log('Code index loaded:', codeIndex.value)
    } else {
      codeIndex.value = null
    }
  } catch (error) {
    console.error('Failed to load code index:', error)
    codeIndex.value = null
  }
}

// 获取文件 AI 描述
async function loadFileAiDescription(filePath) {
  if (!filePath || !newRootPath.value) {
    currentFileAiDescription.value = ''
    return
  }

  try {
    // 检查缓存
    const cacheKey = filePath
    if (aiDescriptionCache.value.has(cacheKey)) {
      currentFileAiDescription.value = aiDescriptionCache.value.get(cacheKey)
      return
    }

    await loadPathSuggestions()
    const repoPath = pathSuggestions.value.find((item) => {
      return filePath.includes(item.value)
    })?.value

    if (!repoPath) {
      currentFileAiDescription.value = ''
      return
    }

    const response = await checkIndexApi(
      repoPath,
      toUnixPath(window.electron.path.relative(repoPath, filePath))
    )

    if (response && response.data.code === 0) {
      const data = response.data.data
      // 从返回的数据中提取描述信息
      let description = ''

      // 优先使用模块描述
      if (data.modules && data.modules.current && data.modules.current.length > 0) {
        description = data.modules.current[0].description || ''
      }

      // 如果没有模块描述，尝试从函数描述中提取
      if (!description && data.functions && Object.keys(data.functions).length > 0) {
        // 获取第一个文件的函数列表
        const firstFileFunctions = Object.values(data.functions)[0]
        if (firstFileFunctions && firstFileFunctions.length > 0) {
          const functionDescriptions = firstFileFunctions
            .map((func) => {
              const parsed = getParsedDescription(func.description)
              return parsed.description
            })
            .filter((desc) => desc && desc.trim())
            .slice(0, 3) // 只取前3个函数的描述

          if (functionDescriptions.length > 0) {
            description = functionDescriptions.join('；')
          }
        }
      }

      // 如果还是没有描述，使用默认文本
      if (!description) {
        description = '暂无 AI 描述信息'
      }

      currentFileAiDescription.value = description
      // 缓存结果
      aiDescriptionCache.value.set(cacheKey, description)
    } else {
      currentFileAiDescription.value = '暂无 AI 描述信息'
    }
  } catch (error) {
    console.error('Failed to load AI description:', error)
    currentFileAiDescription.value = '获取 AI 描述失败'
  }
}

// 防抖获取 AI 描述
function debouncedLoadFileAiDescription(filePath) {
  // 清除之前的定时器
  if (aiDescriptionDebounceTimer.value) {
    clearTimeout(aiDescriptionDebounceTimer.value)
  }

  // 设置新的定时器
  aiDescriptionDebounceTimer.value = setTimeout(() => {
    loadFileAiDescription(filePath)
  }, 500) // 500ms 防抖延迟
}

// 获取悬停节点的 AI 描述
async function loadHoverAiDescription(filePath, event) {
  if (!filePath || !newRootPath.value) {
    return
  }

  try {
    // 检查缓存
    const cacheKey = filePath
    if (aiDescriptionCache.value.has(cacheKey)) {
      const description = aiDescriptionCache.value.get(cacheKey)
      showHoverTooltip(event, description)
      return
    }

    hoverTooltip.value.loading = true
    showHoverTooltip(event, '正在加载 AI 描述...')

    await loadPathSuggestions()
    const repoPath = pathSuggestions.value.find((item) => {
      return filePath.includes(item.value)
    })?.value

    if (!repoPath) {
      showHoverTooltip(event, '暂无 AI 描述信息')
      return
    }

    // 判断是否为根目录
    const relativePath = toUnixPath(window.electron.path.relative(repoPath, filePath))
    const isRootDirectory = relativePath === '' || relativePath === '.' || filePath === repoPath

    const response = await checkIndexApi(repoPath, relativePath)

    if (response && response.data.code === 0) {
      const data = response.data.data
      let description = ''

      // 如果是根目录，从 modules.root 中查找
      if (
        isRootDirectory &&
        data.modules &&
        data.modules.root &&
        Array.isArray(data.modules.root)
      ) {
        const rootModule = data.modules.root.find(
          (module) => module.parent_path === '' && module.path === ''
        )
        if (rootModule && rootModule.description) {
          description = rootModule.description
        }
      } else {
        // 非根目录，使用原有逻辑
        // 优先使用模块描述
        if (data.modules && data.modules.current && data.modules.current.length > 0) {
          description = data.modules.current[0].description || ''
        }

        // 如果没有模块描述，尝试从函数描述中提取
        if (!description && data.functions && Object.keys(data.functions).length > 0) {
          // 获取第一个文件的函数列表
          const firstFileFunctions = Object.values(data.functions)[0]
          if (firstFileFunctions && firstFileFunctions.length > 0) {
            const functionDescriptions = firstFileFunctions
              .map((func) => {
                const parsed = getParsedDescription(func.description)
                return parsed.description
              })
              .filter((desc) => desc && desc.trim())
              .slice(0, 2) // 悬停提示只取前2个函数的描述

            if (functionDescriptions.length > 0) {
              description = functionDescriptions.join('；')
            }
          }
        }
      }

      // 如果还是没有描述，使用默认文本
      if (!description) {
        description = '暂无 AI 描述信息'
      }

      // 缓存结果
      aiDescriptionCache.value.set(cacheKey, description)
      showHoverTooltip(event, description)
    } else {
      showHoverTooltip(event, '暂无 AI 描述信息')
    }
  } catch (error) {
    console.error('Failed to load hover AI description:', error)
    showHoverTooltip(event, '获取 AI 描述失败')
  } finally {
    hoverTooltip.value.loading = false
  }
}

// 显示悬停提示
function showHoverTooltip(event, content) {
  hoverTooltip.value.show = true
  hoverTooltip.value.content = content
  hoverTooltip.value.x = event.clientX + 10
  hoverTooltip.value.y = event.clientY - 10
}

// 隐藏悬停提示
function hideHoverTooltip() {
  // 清除防抖定时器
  if (hoverDebounceTimer.value) {
    clearTimeout(hoverDebounceTimer.value)
    hoverDebounceTimer.value = null
  }

  hoverTooltip.value.show = false
  hoverTooltip.value.content = ''
  hoverTooltip.value.loading = false
}

// 全局鼠标移动处理
function handleGlobalMouseMove(event) {
  // 如果悬停提示正在显示，检查鼠标是否还在目录树区域内
  if (hoverTooltip.value.show) {
    const treeContainer = document.querySelector('.el-tree')
    if (treeContainer && !treeContainer.contains(event.target)) {
      hideHoverTooltip()
    }
  }
}

// 防抖悬停处理
function debouncedHoverHandler(filePath, event) {
  // 清除之前的定时器
  if (hoverDebounceTimer.value) {
    clearTimeout(hoverDebounceTimer.value)
  }

  // 设置新的定时器
  hoverDebounceTimer.value = setTimeout(() => {
    loadHoverAiDescription(filePath, event)
  }, 300) // 300ms 防抖延迟
}

// 复制AI描述到剪贴板
async function copyAiDescriptionToClipboard(filePath) {
  if (!filePath || !newRootPath.value) {
    store.dispatch('snackbar/showSnackbar', {
      message: '无法获取文件路径',
      color: 'error'
    })
    return
  }

  try {
    await loadPathSuggestions()
    const repoPath = pathSuggestions.value.find((item) => {
      return filePath.includes(item.value)
    })?.value

    if (!repoPath) {
      store.dispatch('snackbar/showSnackbar', {
        message: '无法找到对应的仓库路径',
        color: 'error'
      })
      return
    }

    // 判断是否为根目录
    const relativePath = toUnixPath(window.electron.path.relative(repoPath, filePath))
    const isRootDirectory = relativePath === '' || relativePath === '.' || filePath === repoPath

    const response = await checkIndexApi(repoPath, relativePath)

    if (response && response.data.code === 0) {
      const data = response.data.data
      let description = ''

      // 如果是根目录，从 modules.root 中查找
      if (
        isRootDirectory &&
        data.modules &&
        data.modules.root &&
        Array.isArray(data.modules.root)
      ) {
        const rootModule = data.modules.root.find(
          (module) => module.parent_path === '' && module.path === ''
        )
        if (rootModule && rootModule.description) {
          description = rootModule.description
        }
      } else {
        // 非根目录，使用原有逻辑
        // 优先使用模块描述
        if (data.modules && data.modules.current && data.modules.current.length > 0) {
          description = data.modules.current[0].description || ''
        }

        // 如果没有模块描述，尝试从函数描述中提取
        if (!description && data.functions && Object.keys(data.functions).length > 0) {
          // 获取第一个文件的函数列表
          const firstFileFunctions = Object.values(data.functions)[0]
          if (firstFileFunctions && firstFileFunctions.length > 0) {
            const functionDescriptions = firstFileFunctions
              .map((func) => {
                const parsed = getParsedDescription(func.description)
                return parsed.description
              })
              .filter((desc) => desc && desc.trim())
              .slice(0, 5) // 复制时取前5个函数的描述

            if (functionDescriptions.length > 0) {
              description = functionDescriptions.join('\n\n')
            }
          }
        }
      }

      if (description && description !== '暂无 AI 描述信息') {
        await navigator.clipboard.writeText(description)
        store.dispatch('snackbar/showSnackbar', {
          message: 'AI描述已复制到剪贴板',
          color: 'success'
        })
      } else {
        store.dispatch('snackbar/showSnackbar', {
          message: '该文件暂无AI描述信息',
          color: 'warning'
        })
      }
    } else {
      store.dispatch('snackbar/showSnackbar', {
        message: '获取AI描述失败',
        color: 'error'
      })
    }
  } catch (error) {
    console.error('复制AI描述失败:', error)
    store.dispatch('snackbar/showSnackbar', {
      message: '复制AI描述失败',
      color: 'error'
    })
  }
}

// 过滤函数列表（用于代码结构搜索）
function filterFunctions(functions) {
  if (!codeStructureSearch.value || codeStructureSearch.value.trim() === '') {
    return functions
  }

  const searchTerm = codeStructureSearch.value.toLowerCase()
  return functions.filter((func) => {
    // 搜索函数名
    if (func.name.toLowerCase().includes(searchTerm)) {
      return true
    }

    // 搜索函数描述
    const parsedDesc = getParsedDescription(func.description)
    if (parsedDesc.description && parsedDesc.description.toLowerCase().includes(searchTerm)) {
      return true
    }

    // 搜索处理流程
    if (
      parsedDesc.process &&
      parsedDesc.process.some((step) => step.toLowerCase().includes(searchTerm))
    ) {
      return true
    }

    return false
  })
}

// 获取函数详细信息
async function fetchFunctionDetails(functionName, packageName, filePath) {
  try {
    functionTooltip.value.loading = true

    // 根据newRootPath从pathSuggestions中找到对应的项目路径
    let repoPath = newRootPath.value
    if (newRootPath.value && pathSuggestions.value.length > 0) {
      // 首先尝试精确匹配
      let matchedRepo = pathSuggestions.value.find((repo) => {
        return newRootPath.value === repo.local_path || newRootPath.value === repo.value
      })

      // 如果没有精确匹配，再尝试基于路径组件的匹配
      if (!matchedRepo) {
        // 获取newRootPath的最后一个路径组件（项目名称）
        const pathParts = newRootPath.value.split('/')
        const projectName = pathParts[pathParts.length - 1]

        // 查找路径末尾完全匹配项目名的仓库
        matchedRepo = pathSuggestions.value.find((repo) => {
          const repoPathParts = repo.local_path.split('/')
          const repoName = repoPathParts[repoPathParts.length - 1]
          return projectName === repoName
        })

        // 如果仍然没有匹配，使用最接近的匹配（但避免子字符串匹配导致的错误）
        if (!matchedRepo) {
          console.log('[DEBUG] 尝试查找最接近的匹配项目:', projectName)
          // 按照路径长度排序，优先选择较短的路径（避免选择如maas_migu_delivery而不是maas_migu）
          const sortedRepos = [...pathSuggestions.value].sort(
            (a, b) => a.local_path.length - b.local_path.length
          )

          for (const repo of sortedRepos) {
            const repoPathParts = repo.local_path.split('/')
            const repoName = repoPathParts[repoPathParts.length - 1]

            // 检查是否为完整的项目名称，而不是部分匹配
            if (
              repoName === projectName ||
              newRootPath.value.endsWith(repo.local_path) ||
              repo.local_path.endsWith(newRootPath.value)
            ) {
              matchedRepo = repo
              break
            }
          }
        }
      }

      if (matchedRepo) {
        repoPath = matchedRepo.local_path
        console.log('[DEBUG] 找到匹配的项目路径:', {
          newRootPath: newRootPath.value,
          matchedRepoPath: matchedRepo.local_path,
          repoName: matchedRepo.name
        })
      } else {
        console.warn('[DEBUG] 未找到匹配的项目路径，使用newRootPath:', newRootPath.value)
      }
    }

    // filePath 已经是相对路径，直接使用
    console.log('[DEBUG] 获取函数详情:', { functionName, packageName, filePath, repoPath })

    const response = await getFunctionInfo(repoPath, filePath, packageName, functionName)

    console.log('[DEBUG] 函数详情响应:', response)

    if (response && response.data && response.data.code === 0) {
      functionTooltip.value.data = response.data.data.functions[0] || null
      console.log('[DEBUG] 设置函数详情数据:', functionTooltip.value.data)
    } else {
      functionTooltip.value.data = null
      console.log('[DEBUG] 函数详情响应无效或为空')
    }
  } catch {
    console.error('获取函数详情失败')
    functionTooltip.value.data = null
  } finally {
    functionTooltip.value.loading = false
  }
}

// 切换文件编辑锁定状态
async function toggleFileLock() {
  fileEditLocked.value = !fileEditLocked.value

  // 更新Monaco编辑器的只读状态
  monacoOptions.readOnly = fileEditLocked.value
  if (monacoInstance) {
    monacoInstance.updateOptions({
      readOnly: fileEditLocked.value
    })
  }
  monacoBridge.updateOptions({ readOnly: fileEditLocked.value })

  // 如果切换到编辑模式，保存当前文件状态到历史
  if (!fileEditLocked.value && selectedFileName.value && fileContent.value) {
    const currentFilePath = getActiveFilePath()
    await saveToHistory(currentFilePath, fileContent.value, '切换到编辑模式')
  }
}

// 切换时间线显示
async function toggleTimeline() {
  showTimeline.value = !showTimeline.value

  if (showTimeline.value && selectedFileName.value && fileContent.value) {
    // 获取当前文件的完整路径
    const currentFilePath = getActiveFilePath()
    await loadFileHistory(currentFilePath)
  }
}

// 保存文件到历史记录 - 使用 IndexedDB
async function saveToHistory(filePath, content, description = '') {
  try {
    // 检查是否为重复内容
    const isDuplicate = await fileHistoryDB.isDuplicateContent(filePath, content)
    if (isDuplicate) {
      // 根据描述类型提供不同的日志信息
      if (description.includes('恢复到')) {
        console.log(`恢复操作：内容与历史记录重复，无需保存 - ${description}`)
      } else {
        console.log(`跳过保存重复内容 - ${description}`)
      }
      return null // 返回 null 表示没有保存
    }

    // 获取文件语言类型
    const language = getFileLanguage(selectedFileName.value)

    // 保存到 IndexedDB
    const historyItem = await fileHistoryDB.saveHistory(
      filePath,
      content,
      description || `编辑于 ${new Date().toLocaleString()}`,
      { language }
    )

    // 清理过期版本（保留最近 20 个版本）
    await fileHistoryDB.cleanupHistory(filePath, 20)

    console.log('文件历史保存成功:', historyItem)

    // 如果当前正在查看该文件的时间线，刷新历史列表
    if (showTimeline.value && selectedFileName.value === window.electron.path.basename(filePath)) {
      await loadFileHistory(filePath)
    }

    return historyItem
  } catch (error) {
    console.error('保存文件历史失败:', error)
    store.dispatch('snackbar/showSnackbar', {
      message: `保存历史失败：${error.message}`,
      color: 'error'
    })
    throw error // 重新抛出错误以便调用者处理
  }
}

// 加载文件历史记录 - 使用 IndexedDB
async function loadFileHistory(filePath) {
  try {
    // 从 IndexedDB 加载历史记录
    const history = await fileHistoryDB.getFileHistory(filePath, 50)

    // 转换为组件需要的格式
    fileHistory.value = history.map((item) => ({
      id: item.id,
      filename: window.electron.path.basename(filePath),
      content: item.content,
      timestamp: new Date(item.timestamp),
      size: item.size,
      description: item.description,
      metadata: item.metadata,
      hash: item.hash
    }))

    // 添加当前版本到历史（如果有内容）
    if (fileContent.value) {
      const currentItem = {
        id: 'current',
        filename: window.electron.path.basename(filePath),
        content: fileContent.value,
        timestamp: new Date(),
        size: fileContent.value.length,
        description: '当前版本',
        isCurrent: true
      }
      fileHistory.value.unshift(currentItem) // 添加到最前面
    }

    currentHistoryIndex.value = 0 // 默认选中当前版本

    // 加载统计信息
    historyStats.value = await fileHistoryDB.getHistoryStats(filePath)

    console.log(`加载文件历史成功: ${fileHistory.value.length} 个版本`)
  } catch (error) {
    console.error('加载文件历史失败:', error)
    fileHistory.value = []
    currentHistoryIndex.value = -1

    store.dispatch('snackbar/showSnackbar', {
      message: `加载历史失败：${error.message}`,
      color: 'error'
    })
  }
}

// 设置全局快捷键监听
function setupGlobalShortcuts() {
  const handleKeydown = (event) => {
    // 检查是否在编辑模式下
    if (!isCodeFile.value) return

    const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0
    const ctrlCmd = isMac ? event.metaKey : event.ctrlKey

    // Ctrl/Cmd + S: 保存（需要检查只读状态）
    if (ctrlCmd && event.key === 's') {
      if (fileEditLocked.value) return
      event.preventDefault()
      saveCurrentFile()
      return
    }
  }

  // 添加全局键盘监听
  document.addEventListener('keydown', handleKeydown)

  // 返回清理函数
  return () => {
    document.removeEventListener('keydown', handleKeydown)
  }
}
function restoreCurrentVersion() {
  if (fileContent.value && monacoInstance) {
    monacoInstance.setValue(fileContent.value)
    monacoBridge.setValue(fileContent.value)
    currentHistoryIndex.value = fileHistory.value.length - 1

    store.dispatch('snackbar/showSnackbar', {
      message: '已恢复到当前版本',
      color: 'success'
    })
  }
}

// 恢复到某个历史版本
async function restoreToHistoryVersion(index) {
  if (index >= 0 && index < fileHistory.value.length) {
    const historyItem = fileHistory.value[index]

    if (confirm(`确定要恢复到 "${historyItem.description}" 吗？这将会替换当前的文件内容。`)) {
      try {
        // 设置恢复标志，防止触发自动保存
        isRestoringHistory = true

        // 清除任何挂起的自动保存定时器
        if (saveHistoryTimer) {
          clearTimeout(saveHistoryTimer)
          saveHistoryTimer = null
        }

        // 更新文件内容
        fileContent.value = historyItem.content

        // 更新Monaco编辑器内容（不触发变化事件）
        if (monacoInstance) {
          // 临时移除内容变化监听器
          const model = monacoInstance.getModel()
          if (model) {
            // 使用 pushEditOperations 来设置内容，这样不会触发变化事件
            const fullRange = model.getFullModelRange()
            monacoInstance.executeEdits('restore-history', [
              {
                range: fullRange,
                text: historyItem.content
              }
            ])
          } else {
            monacoInstance.setValue(historyItem.content)
            monacoBridge.setValue(historyItem.content)
          }
        } else {
          monacoBridge.setValue(historyItem.content)
        }

        // 只有在内容确实不同时才保存到历史
        const currentFilePath = getActiveFilePath()

        // 检查是否真的需要保存（避免重复内容）
        const isDuplicate = await fileHistoryDB.isDuplicateContent(
          currentFilePath,
          historyItem.content
        )
        if (!isDuplicate) {
          await saveToHistory(
            currentFilePath,
            historyItem.content,
            `恢复到: ${historyItem.description}`
          )
        } else {
          console.log('恢复的内容与历史记录重复，跳过保存')
        }

        // 标记为已保存状态
        hasUnsavedChanges.value = false

        store.dispatch('snackbar/showSnackbar', {
          message: `已恢复到: ${historyItem.description}`,
          color: 'success'
        })
      } catch (error) {
        console.error('恢复历史版本失败:', error)
        store.dispatch('snackbar/showSnackbar', {
          message: `恢复失败：${error.message}`,
          color: 'error'
        })
      } finally {
        // 延迟重置恢复标志，确保所有相关操作完成
        setTimeout(() => {
          isRestoringHistory = false
          console.log('恢复历史版本操作完成')
        }, 1000)
      }
    }
  }
}

// 删除历史版本 - 使用 IndexedDB
async function deleteHistoryVersion(index) {
  if (index >= 0 && index < fileHistory.value.length) {
    const historyItem = fileHistory.value[index]

    // 不能删除当前版本
    if (historyItem.isCurrent) {
      store.dispatch('snackbar/showSnackbar', {
        message: '不能删除当前版本',
        color: 'warning'
      })
      return
    }

    if (confirm('确定要删除这个历史版本吗？')) {
      try {
        // 从 IndexedDB 中删除
        await fileHistoryDB.deleteHistory(historyItem.id)

        // 从本地列表中移除
        fileHistory.value.splice(index, 1)

        // 调整 currentHistoryIndex
        if (currentHistoryIndex.value > index) {
          currentHistoryIndex.value--
        } else if (currentHistoryIndex.value === index) {
          currentHistoryIndex.value = Math.min(
            currentHistoryIndex.value,
            fileHistory.value.length - 1
          )
        }

        store.dispatch('snackbar/showSnackbar', {
          message: '历史版本已删除',
          color: 'success'
        })
      } catch (error) {
        console.error('删除历史版本失败:', error)
        store.dispatch('snackbar/showSnackbar', {
          message: `删除失败：${error.message}`,
          color: 'error'
        })
      }
    }
  }
}

// 获取文件大小的友好显示
function formatFileSize(bytes) {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
}

// 监听文件内容变化，自动保存到历史（防抖）
let saveHistoryTimer = null
let isRestoringHistory = false // 添加标志位，防止恢复时触发自动保存

async function handleContentChange() {
  // 如果正在恢复历史版本，跳过自动保存
  if (isRestoringHistory || (!fileEditLocked.value && selectedFileName.value)) {
    if (isRestoringHistory) {
      console.log('正在恢复历史版本，跳过自动保存')
      return
    }

    // 标记有未保存的更改
    hasUnsavedChanges.value = true

    // 清除之前的定时器
    if (saveHistoryTimer) {
      clearTimeout(saveHistoryTimer)
    }

    // 设置新的定时器，3秒后保存
    saveHistoryTimer = setTimeout(async () => {
      if (fileContent.value && !isRestoringHistory) {
        const currentFilePath = getActiveFilePath()
        await saveToHistory(currentFilePath, fileContent.value, '自动保存')
        // 自动保存后仍然有未保存的更改（只是保存到历史，未保存到磁盘）
        // hasUnsavedChanges.value = true 保持为 true
      }
    }, 3000)
  }
}

// 在onEditorMounted中添加内容变化监听
function setupContentChangeListener(editor) {
  if (editor && editor.onDidChangeModelContent) {
    editor.onDidChangeModelContent(() => {
      handleContentChange()
    })
  }
}

// 处理函数卡片鼠标进入事件
function handleFunctionMouseEnter(event, functionItem, filePath) {
  const rect = event.target.getBoundingClientRect()
  // 确保气泡浮窗不会超出屏幕边界
  const tooltipWidth = 400 // 气泡浮窗最大宽度
  let x = rect.right + 10
  let y = rect.top

  // 如果右侧空间不够，显示在左侧
  if (x + tooltipWidth > window.innerWidth) {
    x = rect.left - tooltipWidth - 10
  }

  // 如果下方空间不够，向上调整
  if (y + 200 > window.innerHeight) {
    y = Math.max(10, y - 200)
  }

  functionTooltip.value.x = x
  functionTooltip.value.y = y
  functionTooltip.value.functionName = functionItem.name
  functionTooltip.value.packageName = functionItem.package || ''
  functionTooltip.value.show = true

  console.log('[DEBUG] 鼠标进入函数卡片:', { functionItem, filePath })
  console.log('[DEBUG] 设置气泡浮窗显示:', functionTooltip.value)
  console.log('[DEBUG] 气泡浮窗位置:', {
    x,
    y,
    rect,
    windowSize: { width: window.innerWidth, height: window.innerHeight }
  })

  // 延迟获取详细信息，避免频繁请求
  setTimeout(() => {
    if (functionTooltip.value.show && functionTooltip.value.functionName === functionItem.name) {
      // filePath 在这里是相对路径，直接传递给 fetchFunctionDetails
      fetchFunctionDetails(functionItem.name, functionItem.package || '', filePath)
    }
  }, 300)
}

// 处理函数卡片鼠标离开事件
function handleFunctionMouseLeave() {
  functionTooltip.value.show = false
  functionTooltip.value.data = null
  functionTooltip.value.loading = false
}

// 在代码中查找文本
// eslint-disable-next-line no-unused-vars
function findInCode() {
  if (!quickFindText.value || !fileContent.value || !monacoInstance) {
    findResults.value = []
    findCurrentIndex.value = -1
    return
  }

  const searchTerm = quickFindText.value

  // 清除之前的搜索装饰
  if (searchDecorations.length) {
    monacoInstance.deltaDecorations(searchDecorations, [])
    searchDecorations = []
  }

  // 使用Monaco的搜索API
  const model = monacoInstance.getModel()
  const matches = model.findMatches(
    searchTerm,
    false, // 不想要搜索整个单词
    false, // 支持正则表达式
    true, // 区分大小写
    null, // 跳过单词分隔符
    true // 支持回滚(可以在前开始)
  )

  findResults.value = matches
  findCurrentIndex.value = findResults.value.length > 0 ? 0 : -1

  // 创建搜索高亮装饰
  if (matches.length > 0) {
    const decorations = matches.map((match) => ({
      range: match.range,
      options: {
        inlineClassName: 'monaco-search-highlight',
        stickiness: monacoGlobal.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges
      }
    }))

    // 添加装饰并保存装饰ID
    searchDecorations = monacoInstance.deltaDecorations([], decorations)

    // 当前选中项特殊高亮
    jumpToResult(findCurrentIndex.value)
  }

  // 显示搜索结果数量
  if (findResults.value.length > 0) {
    store.dispatch('snackbar/showSnackbar', {
      message: `找到 ${findResults.value.length} 个匹配结果`,
      color: 'info'
    })
  } else {
    store.dispatch('snackbar/showSnackbar', {
      message: '未找到匹配结果',
      color: 'warning'
    })
  }
}

// 跳转到特定的搜索结果
function jumpToResult(index) {
  if (index < 0 || index >= findResults.value.length) return

  // 如果Monaco实例未初始化，将操作加入等待队列
  if (!monacoReady) {
    console.log(`Monaco编辑器尚未准备好，缓存跳转操作到索引 ${index}`)
    pendingScrollActions.push(() => jumpToResult(index))
    queueMicrotask(() => flushPendingScrollActions())
    return
  }

  // 再次检查实例
  if (!monacoInstance) {
    console.warn('Monaco编辑器实例仍未初始化，无法跳转到搜索结果')
    return
  }

  // 获取当前选中的结果
  const match = findResults.value[index]

  // 滚动到匹配位置
  monacoInstance.revealRangeInCenter(match.range)

  // 选中文本
  monacoInstance.setSelection(match.range)
}

// 处理函数索引点击：高亮并滚动到指定行
function handleFunctionSelect(functionItem) {
  if (!functionItem) return

  const startLine = Number(functionItem.start_line) || 1
  const endLine = Number(functionItem.end_line) || startLine

  console.log('[FileBrowser][FunctionSelect] Triggered', {
    name: functionItem.name,
    startLine,
    endLine,
    monacoReady,
    hasInstance: !!monacoInstance,
    hasMonaco: !!monacoGlobal
  })

  const runHighlight = () => {
    if (!monacoInstance) {
      console.warn('[FileBrowser][FunctionSelect] Monaco实例不可用，无法定位函数', {
        hasInstance: !!monacoInstance,
        hasMonaco: !!monacoGlobal
      })
      return
    }

    const model = monacoInstance.getModel?.()
    if (!model) {
      console.warn('[FileBrowser][FunctionSelect] Monaco模型不可用，无法定位函数')
      return
    }

    const maxLine = model.getLineCount()
    const safeStart = Math.min(Math.max(1, startLine), maxLine)
    const safeEnd = Math.min(Math.max(safeStart, endLine), maxLine)
    const startColumn = 1
    const endColumn = model.getLineMaxColumn(safeEnd)

    const range = {
      startLineNumber: safeStart,
      startColumn,
      endLineNumber: safeEnd,
      endColumn
    }

    console.log('[FileBrowser][FunctionSelect] Applying highlight', {
      safeStart,
      safeEnd,
      startColumn,
      endColumn
    })

    functionHighlightDecorations = monacoInstance.deltaDecorations(functionHighlightDecorations, [
      {
        range,
        options: {
          isWholeLine: true,
          className: 'monaco-function-highlight',
          linesDecorationsClassName: 'monaco-function-highlight-margin'
        }
      }
    ])

    console.log('[FileBrowser][FunctionSelect] Highlight applied', {
      decorationCount: functionHighlightDecorations.length
    })

    monacoInstance.revealRangeInCenter(range)
    monacoInstance.setSelection(range)
    monacoInstance.focus()
  }

  if (!monacoReady || !monacoInstance) {
    console.log('[FileBrowser][FunctionSelect] Monaco未就绪，加入待执行队列')
    pendingScrollActions.push(runHighlight)
    console.log('[FileBrowser][FunctionSelect] 当前待执行队列长度', pendingScrollActions.length)
    queueMicrotask(() => flushPendingScrollActions())
    return
  }

  console.log('[FileBrowser][FunctionSelect] Monaco已就绪，直接执行定位')
  runHighlight()
}

function clearFunctionHighlight() {
  if (monacoInstance && functionHighlightDecorations.length) {
    console.log('[FileBrowser][FunctionSelect] 清除函数高亮', {
      decorationCount: functionHighlightDecorations.length
    })
    functionHighlightDecorations = monacoInstance.deltaDecorations(
      functionHighlightDecorations,
      []
    )
  }
  functionHighlightDecorations = []
}

// 查找下一个结果
// eslint-disable-next-line no-unused-vars
function findNext() {
  if (findResults.value.length === 0) return

  findCurrentIndex.value = (findCurrentIndex.value + 1) % findResults.value.length
  jumpToResult(findCurrentIndex.value)
}

// 查找上一个结果
// eslint-disable-next-line no-unused-vars
function findPrevious() {
  if (findResults.value.length === 0) return

  findCurrentIndex.value =
    (findCurrentIndex.value - 1 + findResults.value.length) % findResults.value.length
  jumpToResult(findCurrentIndex.value)
}

// 切换左侧面板显示状态
function toggleLeftPanel() {
  showLeftPanel.value = readingFocus.value || !showLeftPanel.value
  readingFocus.value = false

  // 存储用户偏好
  localStorage.setItem('fileBrowser.showLeftPanel', showLeftPanel.value.toString())
}

// 切换右侧面板显示状态
function toggleRightPanel() {
  showRightPanel.value = readingFocus.value || !showRightPanel.value
  readingFocus.value = false

  // 存储用户偏好
  localStorage.setItem('fileBrowser.showRightPanel', showRightPanel.value.toString())
}

// 解析函数描述
function getParsedDescription(description) {
  if (!description) return { description: '', process: [] }

  try {
    // 尝试解析为JSON对象
    const parsed = JSON.parse(description)

    // 提取描述和处理流程
    return {
      description: parsed.description || '',
      process: Array.isArray(parsed.process) ? parsed.process : []
    }
  } catch {
    // 解析失败，返回原始描述
    return { description: description, process: [] }
  }
}

// 文件操作功能
function createNewFile() {
  newFileName.value = ''
  newFileDialog.value = true
}

function createNewFolder() {
  newFolderName.value = ''
  newFolderDialog.value = true
}

async function confirmCreateFile() {
  if (!newFileName.value.trim()) return

  try {
    // 确定创建目录：优先使用右键菜单的目标路径，其次使用当前选中路径的目录，最后使用根路径
    let currentDir
    if (contextMenu.value.target?.path) {
      // 从右键菜单触发，检查目标是文件还是文件夹
      const targetPath = contextMenu.value.target.path
      try {
        const stats = await window.electron.getFileStats(targetPath)
        currentDir = stats.isDirectory ? targetPath : window.electron.path.dirname(targetPath)
      } catch {
        currentDir = window.electron.path.dirname(targetPath)
      }
    } else {
      // 从其他方式触发（如快捷键）
      const activePath = getActiveFilePath()
      currentDir = activePath ? window.electron.path.dirname(activePath) : newRootPath.value
    }

    const newFilePath = window.electron.path.join(currentDir, newFileName.value)

    await window.electron.saveFile(newFilePath, '', { encoding: 'utf-8' })

    // 直接添加新文件节点到目录树
    const newFileNode = {
      name: newFileName.value,
      path: newFilePath,
      isDirectory: false,
      children: undefined
    }
    addNodeToTree(currentDir, newFileNode)

    // 打开新创建的文件
    await loadFileByType(newFilePath)
    const breadcrumbPath = buildBreadcrumb(newFilePath)
    addOrSwitchTab({
      path: newFilePath,
      name: newFileName.value,
      breadcrumbs: breadcrumbPath
    })

    newFileDialog.value = false
    store.dispatch('snackbar/showSnackbar', {
      message: `文件 ${newFileName.value} 创建成功`,
      type: 'success'
    })
  } catch (err) {
    store.dispatch('snackbar/showSnackbar', {
      message: `创建文件失败：${err.message}`,
      type: 'error'
    })
  }
}

async function confirmCreateFolder() {
  if (!newFolderName.value.trim()) return

  try {
    // 确定创建目录：优先使用右键菜单的目标路径，其次使用当前选中路径的目录，最后使用根路径
    let currentDir
    if (contextMenu.value.target?.path) {
      // 从右键菜单触发，检查目标是文件还是文件夹
      const targetPath = contextMenu.value.target.path
      try {
        const stats = await window.electron.getFileStats(targetPath)
        currentDir = stats.isDirectory ? targetPath : window.electron.path.dirname(targetPath)
      } catch {
        currentDir = window.electron.path.dirname(targetPath)
      }
    } else {
      // 从其他方式触发（如快捷键）
      const activePath = getActiveFilePath()
      currentDir = activePath ? window.electron.path.dirname(activePath) : newRootPath.value
    }

    const newFolderPath = window.electron.path.join(currentDir, newFolderName.value)

    await window.electron.createDirectory(newFolderPath)

    // 直接添加新文件夹节点到目录树
    const newFolderNode = {
      name: newFolderName.value,
      path: newFolderPath,
      isDirectory: true,
      children: [] // 新建的空文件夹，子内容为空数组
    }
    addNodeToTree(currentDir, newFolderNode)

    newFolderDialog.value = false
    store.dispatch('snackbar/showSnackbar', {
      message: `文件夹 ${newFolderName.value} 创建成功`,
      type: 'success'
    })
  } catch (err) {
    store.dispatch('snackbar/showSnackbar', {
      message: `创建文件夹失败：${err.message}`,
      type: 'error'
    })
  }
}

// 重命名文件/文件夹
async function renameFile(filePath) {
  renameTargetPath.value = filePath
  renameValue.value = window.electron.path.basename(filePath)
  renameDialog.value = true
}

// 确认重命名
async function confirmRename() {
  if (!renameValue.value.trim() || !renameTargetPath.value) return

  try {
    const oldPath = renameTargetPath.value
    const newPath = window.electron.path.join(
      window.electron.path.dirname(oldPath),
      renameValue.value
    )

    // 检查新文件名是否与原文件名相同
    if (oldPath === newPath) {
      renameDialog.value = false
      return
    }

    // 检查新文件是否已存在
    try {
      await window.electron.getFileStats(newPath)
      store.dispatch('snackbar/showSnackbar', {
        message: '文件名已存在，请选择其他名称',
        type: 'error'
      })
      return
    } catch {
      // 文件不存在，可以继续重命名
    }

    // 使用move接口进行重命名
    await window.electron.moveFile(oldPath, newPath)

    // 如果重命名的是当前打开的文件，更新标签页
    const tabIndex = tabs.value.findIndex((tab) => tab.path === oldPath)
    if (tabIndex !== -1) {
      tabs.value[tabIndex].path = newPath
      tabs.value[tabIndex].name = window.electron.path.basename(newPath)
      if (activeTab.value === tabIndex) {
        // 更新当前选中的文件路径
        if (currentTab.value) {
          currentTab.value.path = newPath
        }
      }
    }

    // 直接更新目录树中的节点
    updateNodeInTree(oldPath, newPath)

    renameDialog.value = false
    store.dispatch('snackbar/showSnackbar', {
      message: `重命名成功`,
      type: 'success'
    })
  } catch (err) {
    store.dispatch('snackbar/showSnackbar', {
      message: `重命名失败：${err.message}`,
      type: 'error'
    })
  }
}

// 直接操作树节点的函数
function addNodeToTree(parentPath, newNode) {
  const parentNode = findNodeByPath(treeData.value, parentPath)
  if (parentNode && parentNode.isDirectory) {
    if (!parentNode.children) {
      parentNode.children = []
    }
    // 检查节点是否已存在
    const existingIndex = parentNode.children.findIndex((child) => child.path === newNode.path)
    if (existingIndex === -1) {
      // 插入新节点并保持排序（目录在前，文件在后，按名称排序）
      const insertIndex = parentNode.children.findIndex((child) => {
        if (newNode.isDirectory && !child.isDirectory) return true
        if (!newNode.isDirectory && child.isDirectory) return false
        return newNode.name.localeCompare(child.name) < 0
      })
      if (insertIndex === -1) {
        parentNode.children.push(newNode)
      } else {
        parentNode.children.splice(insertIndex, 0, newNode)
      }
    }
  }
}

function removeNodeFromTree(nodePath) {
  const parentPath = window.electron.path.dirname(nodePath)
  const parentNode = findNodeByPath(treeData.value, parentPath)
  if (parentNode && parentNode.children) {
    const nodeIndex = parentNode.children.findIndex((child) => child.path === nodePath)
    if (nodeIndex !== -1) {
      parentNode.children.splice(nodeIndex, 1)
    }
  }
}

function updateNodeInTree(oldPath, newPath) {
  const node = findNodeByPath(treeData.value, oldPath)
  if (node) {
    node.path = newPath
    node.name = window.electron.path.basename(newPath)
    // 如果节点有子节点，需要递归更新所有子节点的路径
    if (node.children) {
      updateChildrenPaths(node.children, oldPath, newPath)
    }
  }
}

function updateChildrenPaths(children, oldParentPath, newParentPath) {
  children.forEach((child) => {
    const relativePath = window.electron.path.relative(oldParentPath, child.path)
    child.path = window.electron.path.join(newParentPath, relativePath)
    if (child.children) {
      updateChildrenPaths(child.children, oldParentPath, newParentPath)
    }
  })
}

// 删除文件
async function deleteFileByPath(filePath) {
  const confirmed = await window.electron.showMessageBox({
    type: 'warning',
    buttons: ['删除', '取消'],
    defaultId: 1,
    cancelId: 1,
    message: `确定要删除 "${window.electron.path.basename(filePath)}" 吗？`,
    detail: '此操作不可撤销。'
  })
  console.debug('[FileBrowser] delete confirm result:', confirmed)

  if (confirmed.response === 0) {
    try {
      await window.electron.deleteFile(filePath)

      // 关闭对应的标签页
      const tabIndex = tabs.value.findIndex((tab) => tab.path === filePath)
      if (tabIndex !== -1) {
        removeTab(tabIndex)
      }

      // 直接从目录树中删除节点
      removeNodeFromTree(filePath)

      store.dispatch('snackbar/showSnackbar', {
        message: '文件删除成功',
        type: 'success'
      })
    } catch (err) {
      store.dispatch('snackbar/showSnackbar', {
        message: `删除文件失败：${err.message}`,
        type: 'error'
      })
    }
  }
}

// 右键菜单功能
function showContextMenu(event, type, target = null) {
  event.preventDefault()
  event.stopPropagation()

  const items = getContextMenuItems(type, target)

  contextMenu.value = {
    show: true,
    x: event.clientX,
    y: event.clientY,
    items,
    target,
    targetType: type
  }

  // 确保菜单不会超出屏幕边界
  nextTick(() => {
    const menu = document.querySelector('.context-menu')
    if (menu) {
      const rect = menu.getBoundingClientRect()
      const windowWidth = window.innerWidth
      const windowHeight = window.innerHeight

      if (rect.right > windowWidth) {
        contextMenu.value.x = windowWidth - rect.width - 10
      }
      if (rect.bottom > windowHeight) {
        contextMenu.value.y = windowHeight - rect.height - 10
      }
    }
  })
}

function hideContextMenu() {
  contextMenu.value.show = false
}

function getContextMenuItems(type) {
  const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0
  const cmdOrCtrl = isMac ? 'Cmd' : 'Ctrl'

  if (type === 'tab') {
    return [
      {
        id: 'open-in-folder',
        label: '在文件夹中显示',
        icon: menuIcons.folder,
        action: 'openInFolder'
      },
      { separator: true },
      {
        id: 'copy-path',
        label: '复制路径',
        icon: menuIcons.copyPath,
        action: 'copyPath'
      },
      { separator: true },
      {
        id: 'close-tab',
        label: '关闭',
        shortcut: `${cmdOrCtrl}+W`,
        action: 'closeTab'
      },
      {
        id: 'close-other-tabs',
        label: '关闭其他标签页',
        action: 'closeOtherTabs'
      },
      {
        id: 'close-all-tabs',
        label: '关闭所有标签页',
        action: 'closeAllTabs'
      }
    ]
  }

  if (type === 'file') {
    return [
      {
        id: 'build-index',
        label: '构建索引',
        action: 'buildIndex'
      },
      {
        id: 'analysis-report',
        label: '生成代码分析报告',
        action: 'analysisReport'
      },
      {
        id: 'generate-flowchart',
        label: '解释并生成流程图',
        action: 'generateFlowchart'
      },
      {
        id: 'copy-ai-description',
        label: '复制AI描述',
        action: 'copyAiDescription'
      },
      { separator: true },
      {
        id: 'open',
        label: '打开',
        icon: menuIcons.open,
        action: 'openFile'
      },
      {
        id: 'open-in-folder',
        label: '在文件夹中显示',
        icon: menuIcons.folder,
        action: 'openInFolder'
      },
      { separator: true },
      {
        id: 'copy',
        label: '复制',
        icon: menuIcons.copy,
        shortcut: `${cmdOrCtrl}+C`,
        action: 'copyFile'
      },
      {
        id: 'cut',
        label: '剪切',
        icon: menuIcons.cut,
        shortcut: `${cmdOrCtrl}+X`,
        action: 'cutFile'
      },
      {
        id: 'paste',
        label: '粘贴',
        icon: menuIcons.paste,
        shortcut: `${cmdOrCtrl}+V`,
        action: 'pasteFile',
        disabled: !clipboard.value.path
      },
      { separator: true },
      {
        id: 'new-file',
        label: '新建文件',
        icon: menuIcons.newFile,
        shortcut: `${cmdOrCtrl}+N`,
        action: 'newFile'
      },
      {
        id: 'new-folder',
        label: '新建文件夹',
        icon: menuIcons.newFolder,
        action: 'newFolder'
      },
      { separator: true },
      {
        id: 'rename',
        label: '重命名',
        icon: menuIcons.rename,
        shortcut: 'F2',
        action: 'renameFile'
      },
      {
        id: 'copy-path',
        label: '复制路径',
        icon: menuIcons.copyPath,
        action: 'copyPath'
      },
      { separator: true },
      {
        id: 'delete',
        label: '删除',
        icon: menuIcons.delete,
        shortcut: 'Delete',
        action: 'deleteFile'
      }
    ]
  }

  if (type === 'folder') {
    return [
      {
        id: 'expand-all',
        label: '全部展开',
        icon: menuIcons.expand,
        action: 'expandAll'
      },
      {
        id: 'collapse-all',
        label: '全部折叠',
        icon: menuIcons.collapse,
        action: 'collapseAll'
      },
      { separator: true },
      {
        id: 'folder-stats',
        label: '文件夹统计',
        icon: menuIcons.stats,
        action: 'showFolderStats'
      },
      { separator: true },
      {
        id: 'build-index',
        label: '构建索引',
        action: 'buildIndex'
      },
      {
        id: 'analysis-report',
        label: '生成代码分析报告',
        action: 'analysisReport'
      },
      {
        id: 'generate-flowchart',
        label: '解释并生成流程图',
        action: 'generateFlowchart'
      },
      {
        id: 'copy-ai-description',
        label: '复制AI描述',
        action: 'copyAiDescription'
      },
      { separator: true },
      {
        id: 'open-in-folder',
        label: '在文件夹中显示',
        icon: menuIcons.folder,
        action: 'openInFolder'
      },
      { separator: true },
      {
        id: 'copy',
        label: '复制',
        icon: menuIcons.copy,
        shortcut: `${cmdOrCtrl}+C`,
        action: 'copyFile'
      },
      {
        id: 'cut',
        label: '剪切',
        icon: menuIcons.cut,
        shortcut: `${cmdOrCtrl}+X`,
        action: 'cutFile'
      },
      {
        id: 'paste',
        label: '粘贴',
        icon: menuIcons.paste,
        shortcut: `${cmdOrCtrl}+V`,
        action: 'pasteFile',
        disabled: !clipboard.value.path
      },
      { separator: true },
      {
        id: 'new-file',
        label: '新建文件',
        icon: menuIcons.newFile,
        shortcut: `${cmdOrCtrl}+N`,
        action: 'newFile'
      },
      {
        id: 'new-folder',
        label: '新建文件夹',
        icon: menuIcons.newFolder,
        action: 'newFolder'
      },
      { separator: true },
      {
        id: 'rename',
        label: '重命名',
        icon: menuIcons.rename,
        shortcut: 'F2',
        action: 'renameFile'
      },
      {
        id: 'copy-path',
        label: '复制路径',
        icon: menuIcons.copyPath,
        action: 'copyPath'
      },
      { separator: true },
      {
        id: 'delete',
        label: '删除',
        icon: menuIcons.delete,
        shortcut: 'Delete',
        action: 'deleteFile'
      }
    ]
  }

  return []
}

// 标签页右键菜单处理
function handleTabContextMenu(event, tab, index) {
  showContextMenu(event, 'tab', { tab, index })
}

// 右键菜单动作处理
async function handleContextMenuAction(action) {
  const target = contextMenu.value.target
  hideContextMenu()

  try {
    switch (action) {
      case 'buildIndex':
        if (target?.path) {
          await checkIndexStatus4Toolbar(target.path)
        }
        break

      case 'analysisReport':
        if (target?.path) {
          await generateAnalysisReportForPath(target.path)
        }
        break

      case 'generateFlowchart':
        if (target?.path) {
          await generateFlowchartForPath(target.path)
        }
        break

      case 'copyAiDescription':
        if (target?.path) {
          await copyAiDescriptionToClipboard(target.path)
        }
        break

      case 'expandAll':
        await expandAllNodes(target?.path)
        break

      case 'collapseAll':
        await collapseAllNodes(target?.path)
        break

      case 'showFolderStats':
        if (target?.path) {
          await showFolderStatistics(target.path)
        }
        break

      case 'openFile':
        if (target?.path) {
          await loadFileByType(target.path)
          const breadcrumbPath = buildBreadcrumb(target.path)
          addOrSwitchTab({
            path: target.path,
            name: window.electron.path.basename(target.path),
            breadcrumbs: breadcrumbPath
          })
        }
        break

      case 'openInFolder': {
        const pathToShow = target?.tab?.path || target?.path
        if (pathToShow) {
          await window.electron.showItemInFolder(pathToShow)
        }
        break
      }

      case 'copyFile':
        if (target?.path || target?.tab?.path) {
          clipboard.value = {
            type: 'copy',
            path: target?.path || target?.tab?.path
          }
          store.dispatch('snackbar/showSnackbar', {
            message: '已复制到剪贴板',
            type: 'success'
          })
        }
        break

      case 'cutFile':
        if (target?.path || target?.tab?.path) {
          clipboard.value = {
            type: 'cut',
            path: target?.path || target?.tab?.path
          }
          store.dispatch('snackbar/showSnackbar', {
            message: '已剪切到剪贴板',
            type: 'success'
          })
        }
        break

      case 'pasteFile':
        if (clipboard.value.path) {
          await handlePasteFile(target?.path || newRootPath.value)
        }
        break

      case 'copyPath': {
        const pathToCopy = target?.tab?.path || target?.path
        if (pathToCopy) {
          await navigator.clipboard.writeText(pathToCopy)
          store.dispatch('snackbar/showSnackbar', {
            message: '路径已复制到剪贴板',
            type: 'success'
          })
        }
        break
      }

      case 'closeTab':
        if (target?.index !== undefined) {
          removeTab(target.index)
        }
        break

      case 'closeOtherTabs':
        closeOtherTabs()
        break

      case 'closeAllTabs':
        closeAllTabs()
        break

      case 'newFile':
        createNewFile()
        break

      case 'newFolder':
        createNewFolder()
        break

      case 'renameFile': {
        const pathToRename = target?.path || target?.tab?.path
        if (pathToRename) {
          await renameFile(pathToRename)
        }
        break
      }

      case 'deleteFile': {
        const pathToDelete = target?.path || target?.tab?.path
        if (pathToDelete) {
          await deleteFileByPath(pathToDelete)
        }
        break
      }
    }
  } catch (error) {
    store.dispatch('snackbar/showSnackbar', {
      message: `操作失败：${error.message}`,
      type: 'error'
    })
  }
}

// 粘贴文件处理
async function handlePasteFile(targetDir) {
  if (!clipboard.value.path) return

  const sourcePath = clipboard.value.path
  const fileName = window.electron.path.basename(sourcePath)

  // 检查目标路径是否为目录，如果是文件则使用其父目录
  let actualTargetDir = targetDir
  try {
    const stats = await window.electron.getFileStats(targetDir)
    if (!stats.isDirectory) {
      actualTargetDir = window.electron.path.dirname(targetDir)
    }
  } catch (error) {
    // 如果获取文件状态失败，假设是目录
    console.warn('无法获取目标路径状态，假设为目录:', error)
  }

  // 检查actualTargetDir，如果与sourcePath属于同级目录，则忽略操作
  if (window.electron.path.dirname(sourcePath) === actualTargetDir) {
    store.dispatch('snackbar/showSnackbar', {
      message: '无法将文件移动到自身',
      type: 'warning'
    })
    return
  }
  const targetPath = window.electron.path.join(actualTargetDir, fileName)

  try {
    if (clipboard.value.type === 'copy') {
      await window.electron.copyFile(sourcePath, targetPath)

      // 直接添加复制的文件/文件夹节点到目标目录
      const stats = await window.electron.getFileStats(targetPath)
      const newNode = {
        name: fileName,
        path: targetPath,
        isDirectory: stats.isDirectory,
        children: stats.isDirectory ? null : undefined
      }
      addNodeToTree(actualTargetDir, newNode)

      store.dispatch('snackbar/showSnackbar', {
        message: '文件复制成功',
        type: 'success'
      })
    } else if (clipboard.value.type === 'cut') {
      await window.electron.moveFile(sourcePath, targetPath)

      // 从原位置删除节点
      removeNodeFromTree(sourcePath)

      // 在目标位置添加节点
      const stats = await window.electron.getFileStats(targetPath)
      const newNode = {
        name: fileName,
        path: targetPath,
        isDirectory: stats.isDirectory,
        children: stats.isDirectory ? null : undefined
      }
      addNodeToTree(actualTargetDir, newNode)

      clipboard.value = { type: null, path: null } // 清空剪贴板
      store.dispatch('snackbar/showSnackbar', {
        message: '文件移动成功',
        type: 'success'
      })
    }
  } catch (error) {
    store.dispatch('snackbar/showSnackbar', {
      message: `操作失败：${error.message}`,
      type: 'error'
    })
  }
}

// 标签页操作函数
function closeOtherTabs() {
  if (tabs.value.length <= 1) return

  const currentTab = tabs.value[activeTab.value]
  tabs.value = [currentTab]
  activeTab.value = 0
}

function closeAllTabs() {
  tabs.value = []
  activeTab.value = -1
  fileContent.value = ''
  selectedFileName.value = ''
  selectedFilePath.value = ''
}
</script>

<style scoped>
/* ============================================================
 * FileBrowser — IDE-Grade Token-Driven Stylesheet
 * Zero !important. All colors via var(--gh-xxx) tokens.
 * Dark theme auto-switches via tokens.css overrides.
 * ============================================================ */

/* ── Monaco Editor ── */
.monaco-container { width: 100%; height: 100%; }

/* 艺术版的代码区是一块固定的日间工作面；不继承系统/Vuetify 暗色 token。 */
.reader-location,.reader-plan,.reader-empty button{display:flex;align-items:center;gap:8px}
.reader-location{color:#142858;min-width:0;font-size:13px;font-weight:600;padding-left:10px}
.reader-location span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.reader-location button,.reader-plan,.reader-empty button{color:#2451c6;cursor:pointer;white-space:nowrap;border-radius:6px;padding:6px 10px;font:500 13px var(--gh-font-sans)}
.reader-plan{background:#e6edff;margin-inline:10px}
.reader-plan:hover,.reader-empty button:hover,.reader-location button:hover{background:#d8e5ff}
.reader-empty{display:flex;flex-direction:column;min-height:60vh;gap:12px;align-items:center;justify-content:center;color:#5c7192}
.reader-welcome{max-width:192px;margin:0 auto 12px}
.workspace-item{width:100%;color:inherit;text-align:left}
.workspace-item span{display:block}
.art-code-surface .file-browser-layout{height:100%;min-height:0}
.art-code-surface .content-container{min-height:0;height:auto}
.art-code-surface {
  height:100%!important;
  --gh-brand: #2451c6;
  --gh-brand-subtle: #e6edff;
  color-scheme: light;
  --gh-bg-0: #ffffff;
  --gh-bg-1: #f8fafc;
  --gh-bg-2: #f1f5f9;
  --gh-bg-3: #e8eef6;
  --gh-text-1: #142858;
  --gh-text-2: #35425a;
  --gh-text-3: #66738a;
  --gh-text-4: #8994a8;
  --gh-border: #d4dce8;
  --gh-border-subtle: #e4e9f1;
  --gh-border-strong: #aeb9ca;
  --gh-ide-panel-bg: #f8fafc;
  --gh-ide-panel-border: #d8e0eb;
  --gh-ide-tooltip-bg: #ffffff;
  --gh-ide-tooltip-border: #cfd8e6;
  --gh-ide-ctx-bg: #ffffff;
  --gh-ide-ctx-hover: #eef3f9;
  --gh-ide-fn-bg: #ffffff;
  --gh-ide-fn-bg-hover: #f3f6fa;
  --gh-ide-fn-border: #dbe2ec;
  --gh-ide-fn-border-hover: #bcc8d8;
}

.code-container {
  position: relative;
  width: 100%;
  overflow: auto;
  max-height: calc(100vh - 150px);
}

.code-table {
  width: 100%;
  border-collapse: collapse;
  font-family: var(--gh-font-mono);
}

.myLineHighlight { background: var(--gh-brand-subtle); }

.line-number {
  color: var(--gh-text-3);
  font-size: 0.85rem;
  line-height: 1.5;
  padding: 0 var(--gh-space-2);
  text-align: right;
  user-select: none;
  background: var(--gh-bg-2);
  border-right: 1px solid var(--gh-border-subtle);
  min-width: 4rem;
  vertical-align: top;
  white-space: nowrap;
}

.code-line { padding-left: var(--gh-space-2); white-space: pre; width: 100%; }
.code-line code { display: block; font-family: var(--gh-font-mono); min-height: 1.5em; }

.highlighted-line {
  background-color: var(--gh-warning-subtle);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-1);
}

/* ── Search Highlights ── */
.search-highlight {
  background-color: oklch(75% 0.15 60 / 0.4);
  border-radius: 2px;
  padding: 1px;
}

:deep(.monaco-editor .monaco-function-highlight) {
  background-color: oklch(70% 0.12 200 / 0.25);
}
:deep(.monaco-editor .monaco-function-highlight-margin) {
  background: var(--gh-brand-subtle);
  border-radius: 2px;
}

/* ── Search Result Folder ── */
.search-result-folder {
  background-color: var(--gh-brand-subtle);
  border-radius: var(--gh-radius-sm);
  padding: 2px var(--gh-space-1);
  margin: 1px 0;
  cursor: pointer;
  transition: background-color var(--gh-duration-fast) var(--gh-ease);
}
.search-result-folder:hover { background-color: var(--gh-brand-muted); }

.search-expand-hint {
  color: var(--gh-brand);
  font-size: var(--gh-text-xs);
  opacity: 0.7;
  transition: opacity var(--gh-duration-fast) var(--gh-ease);
}
.search-result-folder:hover .search-expand-hint { opacity: 1; }

/* ── Search Progress ── */
.search-progress-container {
  margin-top: var(--gh-space-2);
  padding: var(--gh-space-2);
  background-color: var(--gh-brand-subtle);
  border-radius: var(--gh-radius-sm);
  border: 1px solid var(--gh-brand-muted);
}
.search-progress-bar {
  width: 100%;
  height: 4px;
  background-color: var(--gh-brand-muted);
  border-radius: 2px;
  overflow: hidden;
  margin-bottom: var(--gh-space-1);
}
.search-progress-fill {
  height: 100%;
  background-color: var(--gh-brand);
  border-radius: 2px;
  transition: width 0.3s var(--gh-ease);
}
.search-progress-text {
  font-size: var(--gh-text-xs);
  color: var(--gh-brand);
  font-weight: var(--gh-weight-medium);
}

/* ── AI Description ── */
.ai-description-section { margin-bottom: var(--gh-space-4); }

.ai-description-content {
  font-family: var(--gh-font-sans);
  line-height: var(--gh-leading-normal);
  color: var(--gh-text-2);
}
.ai-description-content h1,
.ai-description-content h2,
.ai-description-content h3,
.ai-description-content h4 {
  margin-top: var(--gh-space-4);
  margin-bottom: var(--gh-space-2);
  font-weight: var(--gh-weight-semibold);
  line-height: var(--gh-leading-tight);
  color: var(--gh-text-1);
}
.ai-description-content h1 { font-size: 1.5em; border-bottom: 1px solid var(--gh-border-subtle); padding-bottom: 0.3em; }
.ai-description-content h2 { font-size: 1.25em; border-bottom: 1px solid var(--gh-border-subtle); padding-bottom: 0.3em; }
.ai-description-content h3 { font-size: 1.1em; }
.ai-description-content p { margin-bottom: var(--gh-space-3); }
.ai-description-content ul,
.ai-description-content ol { margin-bottom: var(--gh-space-3); padding-left: var(--gh-space-5); }
.ai-description-content li { margin-bottom: var(--gh-space-1); }
.ai-description-content code {
  background-color: var(--gh-brand-subtle);
  padding: 2px var(--gh-space-1);
  border-radius: 3px;
  font-family: var(--gh-font-mono);
  font-size: 0.9em;
}
.ai-description-content pre {
  background-color: var(--gh-bg-2);
  padding: var(--gh-space-3);
  border-radius: var(--gh-radius-md);
  overflow-x: auto;
  margin-bottom: var(--gh-space-3);
}
.ai-description-content pre code { background-color: transparent; padding: 0; }
.ai-description-content blockquote {
  background: var(--gh-bg-2);
  margin: var(--gh-space-3) 0;
  padding: var(--gh-space-4);
  border-radius: var(--gh-radius-md);
  color: var(--gh-text-3);
}
.ai-description-content a { color: var(--gh-brand); text-decoration: none; }
.ai-description-content a:hover { text-decoration: underline; }
.ai-description-collapsed { position: relative; }

/* ── Hover Tooltip ── */
.hover-tooltip-card {
  background-color: var(--gh-ide-tooltip-bg);
  color: var(--gh-text-1);
  border: 1px solid var(--gh-ide-tooltip-border);
  box-shadow: var(--gh-ide-tooltip-shadow);
}
.hover-tooltip-content {
  font-family: var(--gh-font-sans);
  line-height: var(--gh-leading-snug);
  color: var(--gh-text-2);
}
.hover-tooltip-content h1,
.hover-tooltip-content h2,
.hover-tooltip-content h3,
.hover-tooltip-content h4 {
  margin-top: var(--gh-space-2);
  margin-bottom: var(--gh-space-1);
  font-weight: var(--gh-weight-semibold);
  line-height: var(--gh-leading-tight);
  color: var(--gh-text-1);
  font-size: 0.9em;
}
.hover-tooltip-content p { margin-bottom: var(--gh-space-1); font-size: 0.8em; }
.hover-tooltip-content ul,
.hover-tooltip-content ol { margin-bottom: var(--gh-space-1); padding-left: var(--gh-space-4); font-size: 0.8em; }
.hover-tooltip-content li { margin-bottom: 2px; }
.hover-tooltip-content code {
  background-color: var(--gh-bg-3);
  padding: 1px 3px;
  border-radius: 2px;
  font-family: var(--gh-font-mono);
  font-size: 0.75em;
}
.hover-tooltip-content a { color: var(--gh-brand); text-decoration: none; }
.hover-tooltip-content a:hover { text-decoration: underline; }

/* ── Code Table ── */
.code-table tr:hover { background-color: var(--gh-bg-2); }

.description-text {
  max-height: 100px;
  white-space: normal;
  line-height: var(--gh-leading-snug);
  overflow-y: auto;
}
.process-text {
  max-height: 150px;
  overflow-y: auto;
  white-space: normal;
  line-height: var(--gh-leading-snug);
  background-color: var(--gh-bg-2);
  color: var(--gh-text-2);
  padding: var(--gh-space-1);
  border-radius: var(--gh-radius-sm);
  margin-top: var(--gh-space-1);
  border: 1px solid var(--gh-border-subtle);
}

pre {
  font-size: 0.9rem;
  white-space: pre-wrap;
  word-break: break-all;
  margin: 0;
}
:deep(.v-card) { min-height: 200px; }
:deep(.v-application) { height: 100%; }
html, body { height: 100%; overflow: hidden; }

/* ── el-tree: Token-unified dark theme ── */
:deep(.el-tree) {
  --el-tree-node-hover-bg-color: var(--gh-bg-2);
  --el-tree-text-color: var(--gh-text-1);
  --el-tree-expand-icon-color: var(--gh-text-3);
  --el-fill-color-light: var(--gh-bg-2);
  --el-fill-color-blank: var(--gh-bg-0);
  background-color: var(--gh-bg-0);
  color: var(--gh-text-1);
  border-radius: var(--gh-radius-sm);
}
:deep(.el-tree-node__content) { height: 28px; line-height: 28px; }
:deep(.el-tree-node__content:hover) { background-color: var(--gh-bg-2); }
:deep(.el-tree-node.is-current > .el-tree-node__content) {
  background-color: var(--gh-brand-subtle);
  color: var(--gh-brand);
}
:deep(.el-tree-node__expand-icon) { color: var(--gh-text-3); }
:deep(.el-tree-node__label) { font-size: var(--gh-text-sm); color: var(--gh-text-1); }
:deep(.el-tree__empty-block) { background-color: var(--gh-bg-0); border-radius: var(--gh-radius-sm); }

:deep(.el-input) {
  --el-input-bg-color: var(--gh-bg-0);
  --el-input-text-color: var(--gh-text-1);
  --el-input-border-color: var(--gh-border);
  --el-input-hover-border-color: var(--gh-border-strong);
  --el-input-focus-border-color: var(--gh-brand);
  --el-input-placeholder-color: var(--gh-text-4);
  --el-fill-color-blank: var(--gh-bg-0);
  --el-text-color-regular: var(--gh-text-1);
  color: var(--gh-text-1);
}
:deep(.el-input__wrapper) {
  background-color: var(--gh-bg-0) !important;
  color: var(--gh-text-1);
  box-shadow: 0 0 0 1px var(--gh-border) inset !important;
}
:deep(.el-input__wrapper:hover) {
  box-shadow: 0 0 0 1px var(--gh-border-strong) inset !important;
}
:deep(.el-input.is-focus .el-input__wrapper),
:deep(.el-input__wrapper.is-focus) {
  box-shadow: 0 0 0 1px var(--gh-brand) inset !important;
}
:deep(.el-input__inner) {
  background-color: transparent !important;
  color: var(--gh-text-1) !important;
}
:deep(.el-input__inner::placeholder) {
  color: var(--gh-text-4);
}
:deep(.el-input__prefix),
:deep(.el-input__suffix) {
  color: var(--gh-text-3);
}

/* ── Breadcrumbs ── */
.breadcrumb-container {
  overflow-x: auto;
  white-space: nowrap;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
  max-width: 100%;
  padding: 2px var(--gh-space-2);
  border-bottom: 1px solid var(--gh-border-subtle);
}
.breadcrumb-container::-webkit-scrollbar { height: 0; }
:deep(.v-breadcrumbs) { flex-wrap: nowrap; min-width: min-content; }
:deep(.v-breadcrumbs-item) { color: var(--gh-text-3); }
:deep(.v-breadcrumbs-item:hover) { color: var(--gh-text-1); }

/* ── Loading ── */
.loading-container { display: flex; justify-content: center; align-items: center; height: 100vh; }
.loading-svg { width: 80px; height: auto; }

/* ═══ IDE-Grade Layout System ═══ */
.file-browser-layout {
  display: flex;
  flex-direction: column;
  height: 94vh;
  overflow: hidden;
  background: var(--gh-ide-panel-bg);
}

.toolbar-container {
  flex: 0 0 auto;
  border-bottom: 1px solid var(--gh-ide-panel-border);
}

.content-container {
  display: flex;
  flex: 1;
  overflow: hidden;
  height: calc(100vh - var(--gh-ide-toolbar-h));
}

/* ── Left File Tree Panel ── */
.file-tree-panel {
  flex: 0 0 auto;
  height: 100%;
  overflow: auto;
  padding: 0;
  border-right: 1px solid var(--gh-ide-panel-border);
  background: var(--gh-ide-panel-bg);
  color: var(--gh-text-1);
  transition: width var(--gh-duration-normal) var(--gh-ease-smooth);
}

.file-tree-search-container {
  background: transparent;
}

/* ═══ Resizer: ultra-thin with hover reveal ═══ */
.resizer {
  width: var(--gh-ide-resizer-w);
  cursor: col-resize;
  background: transparent;
  position: relative;
  flex: 0 0 auto;
  transition: background var(--gh-duration-fast) var(--gh-ease);
  z-index: 10;
}
.resizer::after {
  content: '';
  position: absolute;
  top: 0; bottom: 0; left: 50%;
  width: 1px;
  transform: translateX(-50%);
  background: var(--gh-ide-panel-border);
  transition: all var(--gh-duration-fast) var(--gh-ease);
}
.resizer:hover::after,
body.resizing .resizer::after {
  width: 3px;
  background: var(--gh-brand);
  opacity: 0.6;
}
.resizer:active::after { opacity: 1; }

.file-tree-card {
  height: 100%;
  overflow-y: hidden;
  overflow-x: auto;
  background: var(--gh-ide-panel-bg);
  color: var(--gh-text-1);
}

/* ── Right File Content Panel ── */
.file-content-panel {
  width: 100%;
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  padding: 0;
  background: var(--gh-bg-0);
  color: var(--gh-text-1);
}

/* ── Vuetify surface overrides: drive bg/color via gh tokens
 *    so the file content panel matches dark/light theme exactly
 *    instead of falling back to Vuetify's surface defaults. ── */
.file-content-panel :deep(.v-toolbar),
.file-content-panel :deep(.v-toolbar__content) {
  background: transparent !important;
  color: var(--gh-text-1);
}

.file-content-panel :deep(.v-tabs),
.file-content-panel :deep(.v-slide-group),
.file-content-panel :deep(.v-slide-group__content),
.file-content-panel :deep(.v-tab) {
  background: transparent !important;
  color: var(--gh-text-2);
}
.file-content-panel :deep(.v-tab:hover) { color: var(--gh-text-1); }
.file-content-panel :deep(.v-tab.v-tab--selected),
.file-content-panel :deep(.v-tab[aria-selected="true"]) {
  color: var(--gh-text-1);
  background: var(--gh-bg-1) !important;
}

.file-content-panel :deep(.v-breadcrumbs),
.file-content-panel :deep(.v-breadcrumbs-item),
.file-content-panel :deep(.v-breadcrumbs-divider) {
  background: transparent !important;
  color: var(--gh-text-3);
}

.file-content-panel :deep(.v-card.main-preview),
.file-content-panel :deep(.main-preview .v-card__overlay),
.file-content-panel :deep(.main-preview .v-card__underlay) {
  background: var(--gh-bg-0) !important;
  background-color: var(--gh-bg-0) !important;
  color: var(--gh-text-1);
  box-shadow: none;
}
.file-content-panel :deep(.v-card-text) {
  background: transparent !important;
  color: var(--gh-text-1);
}
.file-content-panel :deep(.v-divider) {
  border-color: var(--gh-border-subtle) !important;
}

/* Right-side code index sidebar: keep its own panel background */
.file-content-panel :deep(.v-card.code-index-sidebar),
.file-content-panel :deep(.code-index-sidebar .v-card__overlay),
.file-content-panel :deep(.code-index-sidebar .v-card__underlay) {
  background: var(--gh-ide-panel-bg) !important;
  background-color: var(--gh-ide-panel-bg) !important;
  color: var(--gh-text-1);
}

/* ── Code Index Sidebar (Intelligence Dashboard) ── */
.code-index-sidebar {
  max-height: calc(100vh - 150px);
  overflow-y: auto;
  padding: var(--gh-space-2);
  flex: 0 0 auto;
  border-left: 1px solid var(--gh-ide-panel-border);
  background: var(--gh-ide-panel-bg);
}

.file-preview-card {
  display: flex;
  flex-direction: column;
  height: calc(100vh - 150px);
  overflow: hidden;
}
.file-preview-container {
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
:deep(.v-slide-group__container, .v-tabs) { overflow: hidden; }

/* ── el-tree selected ── */
:deep(.el-tree-node.is-selected > .el-tree-node__content) {
  background: var(--gh-bg-3);
  color: var(--gh-text-1);
}

/* ── Code Highlight (hljs) ── */
.hljs {
  background-color: var(--gh-bg-2);
  color: var(--gh-text-1);
}

.preview-content { height: 80vh; }
.preview-content pre {
  white-space: pre;
  word-wrap: normal;
  word-break: normal;
  overflow-x: auto;
  overflow-y: hidden;
  font-size: 0.8rem;
}
.preview-content code.hljs { white-space: pre; }

:deep(.v-input__control) { height: 50px; width: auto; }

/* ── Markdown Content ── */
:deep(.markdown-content),
:deep([v-html]) {
  font-family: var(--gh-font-sans);
  line-height: var(--gh-leading-normal);
  color: var(--gh-text-1);
}
:deep(.markdown-content) h1,
:deep(.markdown-content) h2,
:deep(.markdown-content) h3,
:deep(.markdown-content) h4,
:deep([v-html]) h1,
:deep([v-html]) h2,
:deep([v-html]) h3,
:deep([v-html]) h4 {
  margin-top: var(--gh-space-6);
  margin-bottom: var(--gh-space-4);
  font-weight: var(--gh-weight-semibold);
  line-height: var(--gh-leading-tight);
  color: var(--gh-text-1);
}
:deep(.markdown-content) h1, :deep([v-html]) h1 {
  font-size: 2em;
  border-bottom: 1px solid var(--gh-border-subtle);
  padding-bottom: 0.3em;
}
:deep(.markdown-content) h2, :deep([v-html]) h2 {
  font-size: 1.5em;
  border-bottom: 1px solid var(--gh-border-subtle);
  padding-bottom: 0.3em;
}
:deep(.markdown-content) h3, :deep([v-html]) h3 { font-size: 1.25em; }
:deep(.markdown-content) h4, :deep([v-html]) h4 { font-size: 1em; }
:deep(.markdown-content) a, :deep([v-html]) a { color: var(--gh-brand); text-decoration: none; }
:deep(.markdown-content) a:hover, :deep([v-html]) a:hover { text-decoration: underline; }

:deep(.markdown-content) p,
:deep(.markdown-content) li,
:deep(.markdown-content) td,
:deep([v-html]) p,
:deep([v-html]) li,
:deep([v-html]) td { margin-bottom: var(--gh-space-4); }

:deep(.markdown-content) th,
:deep([v-html]) th { background-color: var(--gh-bg-3); color: var(--gh-text-1); }

:deep(.markdown-content) table,
:deep([v-html]) table,
:deep(.markdown-content) th,
:deep(.markdown-content) td,
:deep([v-html]) th,
:deep([v-html]) td { border-color: var(--gh-border); }

:deep(.markdown-content) img,
:deep([v-html]) img { max-width: 100%; }

:deep(.v-field__input) {
  font-size: 0.8em;
  padding-top: 0;
  padding-bottom: 0;
  margin-top: var(--gh-space-1);
}
:deep(.v-autocomplete__selection) { padding-top: 0; padding-bottom: 0; }

/* ═══ Tab System: Flat, IDE-grade ═══ */
.tab-item {
  max-width: 300px;
  text-transform: none;
  letter-spacing: 0;
  font-weight: var(--gh-weight-normal);
  min-width: 0;
  padding: 0 var(--gh-space-3);
  font-size: var(--gh-text-xs);
}
.tab-item[aria-selected="true"] { font-weight: var(--gh-weight-medium); }
.tabs-wrapper {
  overflow-x: auto;
  border-bottom: 1px solid var(--gh-border-subtle);
}
:deep(.v-tabs .v-tab__slider) { height: 2px; }

/* ═══ Code Search Container ═══ */
.code-search-container {
  position: fixed;
  top: 80px;
  right: 36px;
  z-index: var(--gh-z-dropdown);
  width: 250px;
  height: 40px;
  background: var(--gh-bg-1);
  box-shadow: var(--gh-shadow-md);
  border-radius: var(--gh-radius-sm);
  padding: 14px 18px;
  border: 1px solid var(--gh-border-subtle);
  display: flex;
  align-items: center;
  backdrop-filter: blur(12px);
  transition: width var(--gh-duration-normal) var(--gh-ease),
              border-color var(--gh-duration-normal) var(--gh-ease);
}
.code-search-container:focus-within {
  width: 280px;
  border-color: var(--gh-brand);
}

/* ═══ Context Menu: Native macOS feel ═══ */
.context-menu {
  position: fixed;
  background: var(--gh-ide-ctx-bg);
  border: 1px solid var(--gh-ide-ctx-border);
  border-radius: var(--gh-radius-md);
  box-shadow: var(--gh-ide-ctx-shadow);
  z-index: 10000;
  min-width: 200px;
  padding: var(--gh-space-1) 0;
  backdrop-filter: blur(20px) saturate(1.5);
}
.context-menu-overlay {
  position: fixed;
  top: 0; left: 0; right: 0; bottom: 0;
  z-index: 9999;
  background: transparent;
}
.context-menu-option {
  display: flex;
  align-items: center;
  padding: var(--gh-space-2) var(--gh-space-4);
  cursor: pointer;
  transition: background-color var(--gh-duration-fast) var(--gh-ease);
  font-size: 13px;
  color: var(--gh-text-1);
}
.context-menu-option:hover:not(.disabled) { background: var(--gh-ide-ctx-hover); }
.context-menu-option.disabled { opacity: 0.5; cursor: not-allowed; }
.context-menu-icon { width: 16px; height: 16px; margin-right: var(--gh-space-3); flex-shrink: 0; }
.menu-icon { width: 100%; height: 100%; fill: currentColor; }
.context-menu-text { flex: 1; white-space: nowrap; }
.context-menu-shortcut {
  font-size: 11px;
  color: var(--gh-text-3);
  margin-left: var(--gh-space-4);
  font-family: var(--gh-font-mono);
}
.context-menu-separator {
  height: 1px;
  background: var(--gh-border-subtle);
  margin: var(--gh-space-1) 0;
}

/* ═══ Ant Design Token Bridge ═══
 * Instead of 300 lines of !important overrides,
 * we inject CSS variables that Ant Design reads natively.
 */
:deep(.ant-select-selector) {
  transition: all var(--gh-duration-normal) var(--gh-ease);
  background-color: var(--gh-bg-0);
  border-color: var(--gh-border);
  color: var(--gh-text-1);
}
:deep(.ant-select-selector:hover) { border-color: var(--gh-border-strong); }
:deep(.ant-select-selector:focus) {
  border-color: var(--gh-brand);
  box-shadow: 0 0 0 2px var(--gh-brand-subtle);
}
:deep(.ant-btn) {
  background-color: var(--gh-bg-0);
  border-color: var(--gh-border);
  color: var(--gh-text-1);
  transition: all var(--gh-duration-fast) var(--gh-ease);
}
:deep(.ant-btn:hover) {
  background-color: var(--gh-bg-2);
  border-color: var(--gh-border-strong);
  color: var(--gh-text-1);
}
:deep(.ant-btn-primary) {
  background-color: var(--gh-brand);
  border-color: var(--gh-brand);
  color: #fff;
}
:deep(.ant-btn-primary:hover) {
  background-color: var(--gh-brand-hover);
  border-color: var(--gh-brand-hover);
}
:deep(.ant-btn-text) {
  background-color: transparent;
  border-color: transparent;
  color: var(--gh-text-2);
}
:deep(.ant-btn-text:hover) {
  background-color: var(--gh-bg-2);
  color: var(--gh-text-1);
}
:deep(.ant-btn.ant-btn-dangerous) {
  background-color: transparent;
  border-color: var(--gh-error);
  color: var(--gh-error);
}
:deep(.ant-btn.ant-btn-dangerous:hover) {
  background-color: var(--gh-error-subtle);
}
:deep(.ant-list) {
  background-color: var(--gh-bg-0);
  color: var(--gh-text-1);
}
:deep(.ant-list-item) {
  border-bottom-color: var(--gh-border-subtle);
  color: var(--gh-text-1);
}
:deep(.ant-list-item:hover) { background-color: var(--gh-bg-2); }
:deep(.ant-list-item-meta-title) { color: var(--gh-text-1); }
:deep(.ant-list-item-meta-description) { color: var(--gh-text-3); }
:deep(.ant-tag) {
  background-color: var(--gh-bg-2);
  border-color: var(--gh-border);
  color: var(--gh-text-2);
}
:deep(.ant-divider) { border-color: var(--gh-border-subtle); }
:deep(.ant-input) {
  background-color: var(--gh-bg-0);
  border-color: var(--gh-border);
  color: var(--gh-text-1);
}
:deep(.ant-input:hover) { border-color: var(--gh-border-strong); }
:deep(.ant-input:focus) {
  border-color: var(--gh-brand);
  box-shadow: 0 0 0 2px var(--gh-brand-subtle);
}
:deep(.anticon) { color: inherit; }

/* ── Icon disabled state ── */
.icon-disabled {
  opacity: 0.4;
  filter: grayscale(100%);
}

/* ═══ Timeline Panel System ═══ */
.timeline-panel {
  padding: var(--gh-space-4);
  background: var(--gh-ide-panel-bg);
  border-radius: var(--gh-radius-sm);
  border: 1px solid var(--gh-ide-panel-border);
}
.timeline-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--gh-space-4);
}
.timeline-title {
  font-size: var(--gh-text-sm);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-brand);
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
}
.timeline-title-icon { font-size: 16px; }
.timeline-stats {
  margin-bottom: var(--gh-space-3);
  padding: var(--gh-space-2);
  background: var(--gh-bg-2);
  border-radius: var(--gh-radius-sm);
}
.timeline-stats-text {
  font-size: var(--gh-text-xs);
  color: var(--gh-text-3);
  margin-bottom: var(--gh-space-1);
}
.timeline-list { max-height: 300px; overflow-y: auto; }
.timeline-list::-webkit-scrollbar { width: 3px; }
.timeline-list::-webkit-scrollbar-thumb {
  background: var(--gh-border-subtle);
  border-radius: 2px;
}
.timeline-list::-webkit-scrollbar-track { background: transparent; }
.timeline-list-item {
  cursor: pointer;
  padding: var(--gh-space-2) var(--gh-space-3);
  transition: background var(--gh-duration-fast) var(--gh-ease);
}
.timeline-list-item:hover { background: var(--gh-bg-2); }
.ant-list-item-selected { background-color: var(--gh-brand-subtle); }

.timeline-icon-current { color: var(--gh-success); }
.timeline-icon-history { color: var(--gh-brand); }
.timeline-item-title { font-size: var(--gh-text-xs); color: var(--gh-text-1); }
.timeline-item-desc { font-size: var(--gh-text-xs); color: var(--gh-text-3); }
.timeline-size-tag { margin-left: var(--gh-space-2); }
.timeline-actions-row { display: flex; gap: var(--gh-space-1); }
.timeline-empty { text-align: center; padding: var(--gh-space-6); }
.timeline-empty-icon { font-size: 36px; color: var(--gh-text-4); opacity: 0.5; }
.timeline-empty-text { font-size: var(--gh-text-xs); color: var(--gh-text-3); margin-top: var(--gh-space-2); }
.timeline-footer-actions { display: flex; gap: var(--gh-space-2); margin-top: var(--gh-space-4); }
.timeline-divider { margin: var(--gh-space-3) 0; }

/* ═══ Function Card: Intelligence Dashboard Mode ═══ */
.function-card {
  background: var(--gh-ide-fn-bg);
  border: 1px solid var(--gh-ide-fn-border);
  border-radius: var(--gh-radius-md);
  padding: var(--gh-space-2) var(--gh-space-3);
  cursor: pointer;
  transition: background var(--gh-duration-fast) var(--gh-ease),
              border-color var(--gh-duration-fast) var(--gh-ease),
              box-shadow var(--gh-duration-fast) var(--gh-ease);
}
.function-card:hover {
  background: var(--gh-ide-fn-bg-hover);
  border-color: var(--gh-ide-fn-border-hover);
  box-shadow: var(--gh-shadow-sm);
}

/* ── Function Tooltip Popover ── */
.function-tooltip {
  position: fixed;
  z-index: 10000;
  pointer-events: none;
  animation: fbFadeIn var(--gh-duration-normal) var(--gh-ease);
}
@keyframes fbFadeIn {
  from { opacity: 0; transform: translateY(-5px); }
  to { opacity: 1; transform: translateY(0); }
}

/* ── Unsaved Changes Pulse ── */
@keyframes fbPulse {
  0% { box-shadow: 0 0 0 0 var(--gh-warning-subtle); }
  70% { box-shadow: 0 0 0 8px transparent; }
  100% { box-shadow: 0 0 0 0 transparent; }
}

/* ═══ Scrollbar System: Thin & Hidden until hover ═══ */
.file-tree-panel::-webkit-scrollbar,
.code-index-sidebar::-webkit-scrollbar { width: 4px; height: 4px; }
.file-tree-panel::-webkit-scrollbar-thumb,
.code-index-sidebar::-webkit-scrollbar-thumb {
  background: transparent;
  border-radius: 2px;
  transition: background var(--gh-duration-fast);
}
.file-tree-panel:hover::-webkit-scrollbar-thumb,
.code-index-sidebar:hover::-webkit-scrollbar-thumb {
  background: var(--gh-border-subtle);
}
.file-tree-panel::-webkit-scrollbar-track,
.code-index-sidebar::-webkit-scrollbar-track { background: transparent; }

/* ── Misc polish ── */
.main-preview { border-radius: 0; box-shadow: none; }
:deep(.v-toolbar) { box-shadow: none; }

/* ═══ Welcome Screen ═══ */
.welcome-screen {
  flex: 1;
  display: flex;
  justify-content: center;
  align-items: center;
  background-color: var(--gh-bg-0);
  width: 100%;
  height: 100%;
  overflow-y: auto;
}

.welcome-content {
  width: 100%;
  max-width: 500px;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: var(--gh-space-8) 0;
}

.welcome-logo {
  margin-bottom: var(--gh-space-2);
}

.welcome-title {
  font-family: var(--gh-font-sans);
  font-size: 24px;
  font-weight: 500;
  color: var(--gh-text-1);
  margin-bottom: var(--gh-space-8);
}

.welcome-actions {
  width: 100%;
}

.empty-btn-primary {
  background-color: var(--gh-brand) !important;
  color: #ffffff !important;
  text-transform: none;
  font-weight: 500;
  letter-spacing: normal;
}

.empty-btn-secondary {
  background-color: var(--gh-bg-2) !important;
  color: var(--gh-text-1) !important;
  text-transform: none;
  font-weight: 500;
  letter-spacing: normal;
}

.welcome-workspaces {
  width: 100%;
  text-align: left;
}

.workspaces-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--gh-text-2);
}

.workspace-list {
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-2);
}

.workspace-item {
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-sm);
  padding: 12px 16px;
  cursor: pointer;
  background-color: var(--gh-bg-0);
  transition: all var(--gh-duration-fast) var(--gh-ease);
}

.workspace-item:hover {
  background-color: var(--gh-bg-1);
  border-color: var(--gh-border-hover);
}

.workspace-name {
  font-size: 14px;
  font-weight: 500;
  color: var(--gh-text-1);
  margin-bottom: 4px;
}

.workspace-path {
  font-size: 12px;
  color: var(--gh-text-3);
  font-family: var(--gh-font-mono);
}

.show-more-link {
  color: var(--gh-text-3);
  text-decoration: none;
  transition: color var(--gh-duration-fast) var(--gh-ease);
}
.show-more-link:hover {
  color: var(--gh-text-1);
}

/* ═══ Intelligence Dashboard ═══ */
.fb-dashboard {
  padding: var(--gh-space-3);
}

/* ── Dashboard Header ── */
.fb-dash-header {
  margin-bottom: var(--gh-space-3);
}
.fb-dash-stats {
  display: flex;
  gap: var(--gh-space-4);
  flex-wrap: wrap;
}
.fb-dash-stat {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-1);
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-medium);
  color: var(--gh-text-2);
  padding: var(--gh-space-1) var(--gh-space-2);
  background: var(--gh-bg-2);
  border-radius: var(--gh-radius-sm);
}
.fb-dash-stat svg { color: var(--gh-brand); flex-shrink: 0; }

/* ── AI Description ── */
.fb-ai-desc {
  margin-bottom: var(--gh-space-3);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-md);
  overflow: hidden;
}
.fb-ai-desc-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--gh-space-2) var(--gh-space-3);
  background: var(--gh-bg-2);
  cursor: pointer;
  transition: background var(--gh-duration-fast) var(--gh-ease);
  user-select: none;
}
.fb-ai-desc-header:hover { background: var(--gh-bg-3); }
.fb-ai-desc-label {
  display: inline-flex;
  align-items: center;
  gap: var(--gh-space-1);
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-medium);
  color: var(--gh-brand);
}
.fb-ai-desc-toggle {
  font-size: var(--gh-text-xs);
  color: var(--gh-text-3);
}
.fb-ai-desc-body {
  padding: var(--gh-space-3);
  font-size: var(--gh-text-xs);
  line-height: var(--gh-leading-normal);
  color: var(--gh-text-2);
  transition: max-height var(--gh-duration-slow) var(--gh-ease);
}
.fb-ai-desc-collapsed {
  max-height: 160px;
  overflow: hidden;
  position: relative;
}
.fb-ai-desc-collapsed::after {
  content: '';
  position: absolute;
  bottom: 0; left: 0; right: 0;
  height: 40px;
  background: linear-gradient(transparent, var(--gh-bg-1));
  pointer-events: none;
}

/* ── Dashboard Search ── */
.fb-dash-search {
  position: relative;
  margin-bottom: var(--gh-space-3);
}
.fb-dash-search-icon {
  position: absolute;
  left: var(--gh-space-2);
  top: 50%;
  transform: translateY(-50%);
  color: var(--gh-text-3);
  pointer-events: none;
}
.fb-dash-search-input {
  width: 100%;
  height: 32px;
  padding: 0 var(--gh-space-8) 0 var(--gh-space-8);
  font-size: var(--gh-text-xs);
  font-family: var(--gh-font-sans);
  color: var(--gh-text-1);
  background: var(--gh-bg-0);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-sm);
  outline: none;
  transition: border-color var(--gh-duration-fast) var(--gh-ease),
              box-shadow var(--gh-duration-fast) var(--gh-ease);
}
.fb-dash-search-input::placeholder { color: var(--gh-text-4); }
.fb-dash-search-input:focus {
  border-color: var(--gh-brand);
  box-shadow: 0 0 0 2px var(--gh-brand-subtle);
}
.fb-dash-search-clear {
  position: absolute;
  right: var(--gh-space-2);
  top: 50%;
  transform: translateY(-50%);
  color: var(--gh-text-3);
  cursor: pointer;
  transition: color var(--gh-duration-fast) var(--gh-ease);
}
.fb-dash-search-clear:hover { color: var(--gh-text-1); }

.fb-dash-divider {
  height: 1px;
  background: var(--gh-border-subtle);
  margin: var(--gh-space-2) 0;
}

/* ── Function Group ── */
.fb-fn-group { margin-bottom: var(--gh-space-2); }
.fb-fn-group-header {
  display: flex;
  align-items: center;
  gap: var(--gh-space-1);
  font-size: 11px;
  font-family: var(--gh-font-mono);
  color: var(--gh-text-3);
  padding: var(--gh-space-1) 0;
  margin-bottom: var(--gh-space-1);
}

/* ── Function Row (Compact) ── */
.fb-fn-row {
  border-radius: var(--gh-radius-sm);
  margin-bottom: 1px;
  transition: background var(--gh-duration-fast) var(--gh-ease);
}
.fb-fn-row--hover { background: var(--gh-bg-2); }
.fb-fn-row--expanded { background: var(--gh-bg-2); }

.fb-fn-row-main {
  display: flex;
  align-items: center;
  gap: var(--gh-space-1);
  height: 32px;
  padding: 0 var(--gh-space-2);
  cursor: pointer;
  transition: background var(--gh-duration-fast) var(--gh-ease);
  border-left: 2px solid transparent;
}
.fb-fn-row--hover .fb-fn-row-main,
.fb-fn-row-main:hover {
  border-left-color: var(--gh-brand);
}

.fb-fn-expand-btn {
  width: 16px;
  font-size: 10px;
  color: var(--gh-text-3);
  cursor: pointer;
  flex-shrink: 0;
  text-align: center;
  transition: color var(--gh-duration-fast) var(--gh-ease);
}
.fb-fn-expand-btn:hover { color: var(--gh-text-1); }

.fb-fn-icon {
  color: var(--gh-brand);
  flex-shrink: 0;
}
.fb-fn-name {
  font-size: var(--gh-text-xs);
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1;
  min-width: 0;
}
.fb-fn-line {
  font-size: 10px;
  font-family: var(--gh-font-mono);
  color: var(--gh-text-4);
  white-space: nowrap;
  flex-shrink: 0;
}

/* ── Complexity Heatmap Bar ── */
.fb-fn-heatbar {
  width: 40px;
  height: 4px;
  background: var(--gh-bg-3);
  border-radius: 2px;
  overflow: hidden;
  flex-shrink: 0;
}
.fb-fn-heatbar-fill {
  display: block;
  height: 100%;
  border-radius: 2px;
  transition: width var(--gh-duration-entrance) var(--gh-ease-smooth);
}
.fb-fn-heatbar--low { background: var(--gh-ide-fn-complexity-low); }
.fb-fn-heatbar--mid { background: var(--gh-ide-fn-complexity-mid); }
.fb-fn-heatbar--high { background: var(--gh-ide-fn-complexity-high); }
.fb-fn-heatbar--critical { background: var(--gh-ide-fn-complexity-critical); }

/* ── Function Detail (Expanded) ── */
.fb-fn-detail {
  padding: var(--gh-space-2) var(--gh-space-3) var(--gh-space-3) var(--gh-space-8);
  animation: fbDetailSlide var(--gh-duration-normal) var(--gh-ease);
}
@keyframes fbDetailSlide {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: translateY(0); }
}

.fb-fn-detail-desc {
  font-size: var(--gh-text-xs);
  color: var(--gh-text-2);
  line-height: var(--gh-leading-snug);
  margin-bottom: var(--gh-space-2);
}
.fb-fn-detail-process {
  margin-bottom: var(--gh-space-2);
  padding: var(--gh-space-2);
  background: var(--gh-bg-3);
  border-radius: var(--gh-radius-sm);
  font-size: 11px;
  color: var(--gh-text-2);
  line-height: var(--gh-leading-snug);
}
.fb-fn-detail-step {
  display: flex;
  gap: var(--gh-space-1);
  margin-bottom: 2px;
}
.fb-fn-detail-step-num {
  color: var(--gh-brand);
  font-weight: var(--gh-weight-semibold);
  flex-shrink: 0;
  width: 14px;
  text-align: right;
}

/* ── Metrics Row ── */
.fb-fn-detail-metrics {
  display: flex;
  gap: var(--gh-space-2);
  flex-wrap: wrap;
  margin-bottom: var(--gh-space-2);
}
.fb-fn-metric {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10px;
  padding: 2px var(--gh-space-2);
  background: var(--gh-bg-0);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-full);
}
.fb-fn-metric-label {
  color: var(--gh-text-3);
  font-weight: var(--gh-weight-normal);
}
.fb-fn-metric-val {
  font-weight: var(--gh-weight-semibold);
  color: var(--gh-text-1);
  font-family: var(--gh-font-mono);
}
.fb-fn-metric--low .fb-fn-metric-val,
.fb-fn-metric--low { color: var(--gh-ide-fn-complexity-low); }
.fb-fn-metric--mid .fb-fn-metric-val,
.fb-fn-metric--mid { color: var(--gh-ide-fn-complexity-mid); }
.fb-fn-metric--high .fb-fn-metric-val,
.fb-fn-metric--high { color: var(--gh-ide-fn-complexity-high); }
.fb-fn-metric--critical .fb-fn-metric-val,
.fb-fn-metric--critical { color: var(--gh-ide-fn-complexity-critical); }

.fb-fn-detail-pkg {
  font-size: 10px;
  font-family: var(--gh-font-mono);
  color: var(--gh-success);
  padding: 2px var(--gh-space-2);
  background: var(--gh-success-subtle);
  border-radius: var(--gh-radius-sm);
  display: inline-block;
}
</style>
