<template>
  <v-app>
    <!-- 侧边抽屉 -->
    <v-navigation-drawer
      v-model="drawer"
      app
      :rail="!paper"
      :permanent="paper"
      :dark="isDark"
      :color="isDark ? 'black' : 'white'"
      :style="{ paddingTop: paper ? '44px' : '30px' }"
      :width="paper ? (expandedNav || showTools ? 258 : 56) : 72"
      class="drag-region app-drawer"
    >
      <WorkspaceNavigation
        v-if="paper"
        v-show="!showTools"
        :expanded="expandedNav"
        @search="$refs.workspaceSearch.open($event)"
      >
        <button
          type="button" class="rail-button no-drag-region"
          :title="$t('quickStart.workspace.toolsButton')"
          :aria-label="$t('quickStart.workspace.toolsButton')"
          @click="showTools = true"
        >
          <v-icon :icon="updateAvailable ? 'mdi-cloud-download-outline' : 'mdi-tune-variant'" size="20" />
        </button>
      </WorkspaceNavigation>
      <v-list v-show="!paper || showTools" dense :class="{ 'workspace-options': paper }">
        <v-list-item v-if="paper" class="no-drag-region" prepend-icon="mdi-arrow-left" :title="$t('quickStart.workspace.back')" @click="showTools = false" />
        <!-- 发现新版本 (置顶) -->
        <v-list-item v-if="updateAvailable" :title="paper ? $t('layout.sideButtons.newVersion', {version:updateInfo?.version}) : undefined" class="no-drag-region" @click="showUpdateDialog = true">
          <v-tooltip activator="parent" location="end">
            {{ $t('layout.sideButtons.newVersion', { version: updateInfo?.version }) }}
          </v-tooltip>
          <template #prepend>
            <v-icon color="error" size="large">mdi-cloud-download</v-icon>
          </template>
        </v-list-item>

        <v-divider></v-divider>

        <!-- 遍历导航项 -->
        <template v-for="(item, index) in paper ? [] : navItems" :key="item.title">
          <v-list-item
            v-if="!item.children"
            class="no-drag-region"
            :prepend-icon="item.icon"
            :class="{ 'text-white': isDark, 'text-black': !isDark }"
            size="medium"
            active-class="active-link"
            :active="$route.path === item.to"
            :disabled="item.disabled"
            @click="handleNav(item)"
          >
            <v-tooltip activator="parent" location="end">
              {{ getNavTitle(item) }}
            </v-tooltip>
          </v-list-item>

          <!-- 有子菜单时使用悬浮菜单 -->
          <v-menu
            v-if="item.children"
            :key="`${item.title}-menu-${index}`"
            :close-on-content-click="false"
            location="end"
            offset="10"
            :disabled="item.disabled"
          >
            <template #activator="{ props }">
              <v-list-item
                class="no-drag-region"
                v-bind="props"
                :prepend-icon="item.icon"
                :class="{ 'text-white': isDark, 'text-black': !isDark }"
                size="medium"
                active-class="active-link"
                :active="isParentMenuActive(item)"
                :disabled="item.disabled"
              >
                <v-tooltip activator="parent" location="end">
                  {{ getNavTitle(item) }}
                </v-tooltip>
              </v-list-item>
            </template>
            <v-list
              :bg-color="isDark ? 'black' : 'white'"
              :class="{ 'text-white': isDark, 'text-black': !isDark }"
              density="compact"
            >
              <v-list-item
                v-for="(child, i) in item.children"
                :key="`${item.title}-${i}`"
                :prepend-icon="child.icon"
                :title="getNavTitle(child)"
                :class="{ 'text-white': isDark, 'text-black': !isDark }"
                size="small"
                active-class="active-link"
                :active="$route.path === child.to"
                :disabled="child.disabled"
                @click="handleNav(child)"
              ></v-list-item>
            </v-list>
          </v-menu>
        </template>

        <v-divider class="my-2"></v-divider>

        <!-- 功能按钮区域 -->
        <!-- 环境状态 -->
        <!-- <v-list-item class="no-drag-region" @click="goToConfig">
          <v-tooltip activator="parent" location="end"> 环境配置 </v-tooltip>
          <template #prepend>
            <v-icon :color="healthChipColor" size="small">{{ healthChipIcon }}</v-icon>
          </template>
        </v-list-item> -->

        <!-- 核心服务 -->
        <v-list-item class="no-drag-region" :disabled="isTogglingApp" :title="paper ? ($t('layout.sideButtons.coreService')) : undefined" @click="serviceActionError = ''; coreDialog = true">
          <v-tooltip activator="parent" location="end">{{
            $t('layout.sideButtons.coreService')
          }}</v-tooltip>
          <template #prepend>
            <v-icon :color="chipColor" size="small">{{ chipIcon }}</v-icon>
          </template>
        </v-list-item>

        <!-- 索引服务 -->
        <v-list-item class="no-drag-region" :disabled="isTogglingFm" :title="paper ? ($t('layout.sideButtons.indexService')) : undefined" @click="serviceActionError = ''; fmDialog = true">
          <v-tooltip activator="parent" location="end">{{
            $t('layout.sideButtons.indexService')
          }}</v-tooltip>
          <template #prepend>
            <v-icon :color="fmHttpChipColor" size="small">{{ fmHttpChipIcon }}</v-icon>
          </template>
        </v-list-item>

        <!-- 重新加载 -->
        <v-list-item class="no-drag-region" :title="paper ? ($t('layout.sideButtons.reload')) : undefined" @click="reloadPage">
          <v-tooltip activator="parent" location="end">{{
            $t('layout.sideButtons.reload')
          }}</v-tooltip>
          <template #prepend>
            <v-icon size="small">mdi-refresh</v-icon>
          </template>
        </v-list-item>

        <!-- 重启所有服务 -->
        <v-list-item
          class="no-drag-region"
           :title="paper ? $t('layout.sideButtons.restartAll') : undefined"
          :disabled="isRestarting"
          @click="handleRestartService('both')"
        >
          <v-tooltip activator="parent" location="end">{{
            $t('layout.sideButtons.restartAll')
          }}</v-tooltip>
          <template #prepend>
            <v-icon size="small">mdi-laptop</v-icon>
          </template>
        </v-list-item>

        <!-- 切换显示模式 -->
        <v-list-item class="no-drag-region" :title="paper ? (isCompactMode ? $t('layout.sideButtons.toggleStandard') : $t('layout.sideButtons.toggleCompact')) : undefined" @click="toggleCompactMode">
          <v-tooltip activator="parent" location="end">
            {{
              isCompactMode
                ? $t('layout.sideButtons.toggleStandard')
                : $t('layout.sideButtons.toggleCompact')
            }}
          </v-tooltip>
          <template #prepend>
            <v-icon size="small">{{
              isCompactMode ? 'mdi-magnify-plus' : 'mdi-magnify-minus'
            }}</v-icon>
          </template>
        </v-list-item>

        <!-- GitHub连接状态 -->
        <v-list-item :title="paper ? ($t('layout.sideButtons.github')) : undefined" class="no-drag-region">
          <v-tooltip activator="parent" location="end">{{
            $t('layout.sideButtons.github')
          }}</v-tooltip>
          <template #prepend>
            <ProxyStatus />
          </template>
        </v-list-item>

        <!-- 控制台 -->
        <v-list-item class="no-drag-region" :title="paper ? ($t('layout.sideButtons.console')) : undefined" @click="toggleLogConsole">
          <v-tooltip activator="parent" location="end">{{
            $t('layout.sideButtons.console')
          }}</v-tooltip>
          <template #prepend>
            <v-icon size="small">mdi-console</v-icon>
          </template>
        </v-list-item>
      </v-list>
    </v-navigation-drawer>

    <WorkspaceSearch v-if="paper" ref="workspaceSearch" />

    <!-- 顶部标签栏 -->
    <div
      class="tabs-toolbar drag-region"
      :class="{ 'dark-toolbar': isDark, 'macos-toolbar': isMacOS }"
    >
      <div v-if="isMacOS" class="tabs-native-drag-rail" aria-hidden="true"></div>
      <div
        class="tabs-container drag-region"
        @dragover="onTabsDragOver"
        @drop="onTabsContainerDrop"
      >
        <!-- 导航：返回 / 前进 -->
        <div class="toolbar-nav-buttons no-drag-region mr-2">
          <v-btn v-if="paper" icon size="small" variant="text" :aria-label="$t('quickStart.workspace.toggleNav')" :aria-expanded="expandedNav" @click="toggleWorkspaceNav">
            <v-icon size="18">mdi-dock-left</v-icon>
          </v-btn>
          <v-btn :aria-label="$t('layout.topbar.back')" size="small" variant="text" :disabled="!canGoBack" @click="goBackCurrentTab">
            <v-icon size="small">mdi-arrow-left</v-icon>
          </v-btn>
          <v-btn :aria-label="$t('layout.topbar.forward')" size="small" variant="text" :disabled="!canGoForward" @click="goForwardCurrentTab">
            <v-icon size="small">mdi-arrow-right</v-icon>
          </v-btn>
        </div>
        <div v-if="openTabs.length > 0" class="tabs-scroll-wrapper">
          <div class="tabs-viewport">
            <v-tabs
              ref="tabsRef"
              :model-value="activeTabIndex"
              @update:model-value="switchToTab(openTabs[$event])"
              density="compact"
              height="40"
              show-arrows
              class="tabs-wrapper"
            >
              <v-tab
                v-for="(tab, index) in openTabs"
                :key="tab.id"
                :value="index"
                class="tab-item no-drag-region"
                :draggable="!tab.paperclipResourceKind"
                @dragstart="onTabDragStart(index, $event)"
                @drag="onTabDrag"
                @dragend="onTabDragEnd"
                @dragover="onTabDragOver"
                @drop.stop="onTabDrop(index, $event)"
              >
                <v-icon v-if="tab.icon" size="small" class="mr-2">{{ tab.icon }}</v-icon>
                <span class="tab-text">{{ getTabTitle(tab) }}</span>
                <v-btn
                  v-if="tab.closable"
                  size="x-small"
                  variant="text"
                  class="tab-close-btn ml-1" :aria-label="$t('quickStart.workspace.close') + ' ' + getTabTitle(tab)"
                  @click.stop="closeTab(index)"
                >
                  <v-icon size="12">mdi-close</v-icon>
                </v-btn>
              </v-tab>
            </v-tabs>
          </div>
        </div>
        <div v-else class="empty-tabs window-drag-surface drag-region">
          <span class="text-caption text-medium-emphasis">{{ $t('layout.topbar.noTabs') }}</span>
        </div>
        <div class="tabs-toolbar-actions no-drag-region">
          <v-btn v-if="paper" variant="outlined" size="small" class="workspace-find" :aria-label="$t('quickStart.workspace.search')" :title="$t('quickStart.workspace.search')" @click="$refs.workspaceSearch.open()">
            <v-icon size="17" class="mr-1">mdi-magnify</v-icon>{{ isMacOS ? '⌘ K' : 'Ctrl K' }}
          </v-btn>
          <v-tooltip :text="$t('quickStart.workspace.newTab')" location="bottom">
            <template #activator="{ props }">
              <v-btn
                v-bind="props"
                icon
                size="x-small"
                variant="text"
                :aria-label="$t('quickStart.workspace.newTab')"
                @click="openTab(addableTabItems[0])"
              >
                <v-icon size="17">mdi-plus</v-icon>
              </v-btn>
            </template>
          </v-tooltip>
          <v-menu location="bottom end" :close-on-content-click="true">
            <template #activator="{ props }">
              <v-btn
                v-bind="props"
                icon
                size="x-small"
                variant="text"
                :aria-label="$t('quickStart.workspace.options')"
              >
                <v-icon size="15">mdi-chevron-down</v-icon>
              </v-btn>
            </template>
            <v-list class="tabs-add-menu" density="compact" max-height="420">
              <v-list-item
                v-for="item in addableTabItems"
                :key="item.to"
                :prepend-icon="item.icon"
                :title="getNavTitle(item)"
                @click="paper ? openWorkspace(item.to, undefined, true) : openTab(item)"
              />
            </v-list>
          </v-menu>
        </div>
        <div class="tabs-window-drag-handle drag-region" aria-hidden="true"></div>
      </div>
    </div>
    <!-- 主体区域：条件渲染 router-view 或加载状态 -->
    <v-main class="custom-main">
      <!-- 服务未准备就绪时显示加载状态 -->
      <div
        v-if="!servicesReady && !isStandalonePage && !isBypassLoadingPage"
        class="loading-container"
      >
        <div class="loading-content">
          <v-progress-circular
            indeterminate
            size="x-small"
            color="primary"
            class="mb-4"
          ></v-progress-circular>
          <h3 class="text-h6 mb-2">{{ $t('layout.bootstrap.waiting') }}</h3>
          <p class="text-body-2 text-medium-emphasis mb-4">{{ $t('layout.bootstrap.hint') }}</p>

          <p v-if="appHealthError || fmHealthError" role="alert" class="workspace-health-error">
            {{ appHealthError || fmHealthError }}
          </p>
          <!-- 服务状态显示 -->
          <div class="service-status">
            <!-- 一键重启所有服务按钮（只要有一个服务异常就显示） -->
            <v-btn
              v-if="appHealthState !== '已启动' || fmHttpHealthState !== '已启动'"
              variant="text"
              color="error"
              size="small"
              class="ml-4"
              @click="handleRestartService('both')"
            >
              <span>{{ $t('layout.bootstrap.restartHint') }}</span>
            </v-btn>
            <div class="status-item">
              <v-icon :color="appHealthState === '已启动' ? 'success' : 'warning'" class="mr-2">
                {{ appHealthState === '已启动' ? 'mdi-check-circle' : 'mdi-progress-clock' }}
              </v-icon>
              <span>{{ $t('layout.bootstrap.coreService') }}: {{ appHealthState }}</span>
            </div>
            <div class="status-item">
              <v-icon :color="fmHttpHealthState === '已启动' ? 'success' : 'warning'" class="mr-2">
                {{ fmHttpHealthState === '已启动' ? 'mdi-check-circle' : 'mdi-progress-clock' }}
              </v-icon>
              <span>{{ $t('layout.bootstrap.indexService') }}: {{ fmHttpHealthState }}</span>
            </div>
            <div class="status-item">
              <v-icon :color="healthState === 'yes' ? 'success' : 'warning'" class="mr-2">
                {{ healthState === 'yes' ? 'mdi-check-circle' : 'mdi-progress-clock' }}
              </v-icon>
              <span
                >{{ $t('layout.bootstrap.envCheck') }}:
                {{
                  healthState === 'yes'
                    ? $t('layout.bootstrap.envPassed')
                    : $t('layout.bootstrap.envChecking')
                }}</span
              >
            </div>
          </div>

          <!-- 实时日志显示 -->
          <div v-if="serviceLogs.length > 0" class="service-logs mt-4">
            <h4 class="text-subtitle-2 mb-2">{{ $t('layout.bootstrap.logsTitle') }}</h4>
            <div class="log-container">
              <div
                v-for="(log, index) in serviceLogs.slice(-10).reverse()"
                :key="index"
                class="log-entry"
                :class="{
                  'log-info': log.type === 'info',
                  'log-error': log.type === 'error',
                  'log-success': log.type === 'success'
                }"
              >
                <v-icon
                  :color="
                    log.type === 'error' ? 'error' : log.type === 'success' ? 'success' : 'info'
                  "
                  size="small"
                  class="mr-2"
                >
                  {{
                    log.type === 'error'
                      ? 'mdi-alert-circle'
                      : log.type === 'success'
                        ? 'mdi-check-circle'
                        : 'mdi-information'
                  }}
                </v-icon>
                <span class="log-service"
                  >[{{
                    log.serviceName === 'app'
                      ? $t('layout.bootstrap.logCoreTag')
                      : $t('layout.bootstrap.logIndexTag')
                  }}]</span
                >
                <span class="log-message">{{ log.message }}</span>
                <span class="log-time">{{ formatLogTime(log.timestamp) }}</span>
              </div>
            </div>
          </div>

          <!-- 骨架屏 -->
          <!-- <div class="skeleton-container mt-6">
            <v-skeleton-loader type="card" class="mb-4"></v-skeleton-loader>
            <v-skeleton-loader type="list-item-two-line" class="mb-2"></v-skeleton-loader>
            <v-skeleton-loader type="list-item-two-line" class="mb-2"></v-skeleton-loader>
          </div> -->
        </div>
      </div>

      <!-- 服务准备就绪或独立页面时显示正常内容 -->
      <div
        v-else
        class="router-view-container"
        :aria-busy="isTabSwitching"
        :style="{ visibility: !paper && isTabSwitching ? 'hidden' : 'visible' }"
      >
        <div
          v-if="activePaperclipTerminalWaiting"
          class="paperclip-resource-waiting"
          data-paperclip-terminal-waiting
        >
          <v-icon size="32">mdi-console-line</v-icon>
          <strong>终端等待你的确认</strong>
          <span>只有这一次真实点击会启动当前工作区终端。</span>
          <button
            :id="activePaperclipActivationControlId"
            type="button"
            class="paperclip-resource-activate no-drag-region"
            @click="redeemActivePaperclipTerminal"
          >
            打开终端
          </button>
        </div>
        <component
          :is="activePaperclipResourceComponent"
          v-else-if="activePaperclipResourceComponent"
          :key="viewCacheKey"
          :resource-session-id="activePaperclipResourceSessionId"
        />
        <div
          v-else-if="activePaperclipResourcePending"
          class="paperclip-resource-waiting"
          data-paperclip-resource-pending
          role="status"
        >
          <v-progress-circular
            v-if="activePaperclipResourceTab.paperclipResourceState !== 'error'"
            indeterminate
            size="32"
          />
          <v-icon v-else size="32" color="error">mdi-alert-circle-outline</v-icon>
          <strong>{{
            activePaperclipResourceTab.paperclipResourceState === 'error'
              ? '资源会话未能打开'
              : '正在准备只读资源…'
          }}</strong>
        </div>
        <RouterView v-else v-slot="{ Component }">
          <Suspense>
            <KeepAlive :exclude="['PaperclipWorkspaceHost']">
              <component
                :is="Component"
                :key="viewCacheKey"
                :theme="isDark ? 'dark' : 'light'"
                @host-intent="handlePaperclipHostIntent"
              />
            </KeepAlive>
          </Suspense>
        </RouterView>
      </div>

      <!-- 标签页切换loading覆盖层 -->
      <div v-if="isTabSwitching" class="tab-switching-overlay">
        <div class="tab-switching-content">
          <v-progress-circular
            indeterminate
            size="32"
            color="primary"
            class="mb-3"
          ></v-progress-circular>
        </div>
      </div>
      <v-snackbar
        v-model="showConfigSnackbar"
        :timeout="15000"
        top
        right
        color="red"
        elevation="2"
        @click="goToConfig"
      >
        {{ $t('layout.envBanner.needInit') }}
      </v-snackbar>
    </v-main>
    <!-- 核心服务操作对话框 -->
    <v-dialog v-model="coreDialog" max-width="500" persistent>
      <v-card class="elevation-8">
        <v-card-title class="d-flex align-center pa-4">
          <v-icon class="mr-2" size="small">mdi-laptop</v-icon>
          <span class="text-subtitle-1 font-weight-medium">{{
            $t('layout.dialogs.coreService.title')
          }}</span>
        </v-card-title>

        <v-card-text class="pa-4">
          <div class="mb-3">
            <v-chip
              :color="chipColor"
              :prepend-icon="chipIcon"
              variant="flat"
              size="small"
              class="mb-2"
            >
              {{ appHealthState }}
            </v-chip>
          </div>

          <p v-if="serviceActionError || appHealthError" role="alert" class="workspace-health-error mb-3">
            {{ serviceActionError || appHealthError }}
          </p>
          <v-alert type="info" variant="tonal" class="mb-3 text-caption" density="compact">
            {{ $t('layout.dialogs.coreService.desc') }}
          </v-alert>

          <div class="d-flex flex-column gap-2">
            <v-btn
              color="success"
              variant="outlined"
              size="small"
              :disabled="isTogglingApp || appHealthState === '已启动'"
              :loading="isTogglingApp && appHealthState !== '已启动'"
              prepend-icon="mdi-play"
              block
              class="text-caption"
              @click="handleAppService('start')"
            >
              {{ $t('layout.dialogs.coreService.start') }}
            </v-btn>

            <v-btn
              color="error"
              variant="outlined"
              size="small"
              :disabled="isTogglingApp || appHealthState === '已关闭'"
              :loading="isTogglingApp && appHealthState !== '已关闭'"
              prepend-icon="mdi-stop"
              block
              class="text-caption"
              @click="handleAppService('stop')"
            >
              {{ $t('layout.dialogs.coreService.stop') }}
            </v-btn>

            <v-btn
              color="warning"
              variant="outlined"
              size="small"
              :disabled="isRestarting"
              prepend-icon="mdi-restart"
              block
              class="text-caption"
              @click="handleRestartService('core')"
            >
              {{ $t('layout.dialogs.coreService.restart') }}
            </v-btn>
          </div>
        </v-card-text>

        <v-card-actions class="pa-4 pt-0">
          <v-spacer></v-spacer>
          <v-btn
            color="grey"
            variant="text"
            size="small"
            class="text-caption"
            :disabled="isTogglingApp"
            @click="coreDialog = false"
          >
            {{ $t('layout.dialogs.common.close') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 索引服务操作对话框 -->
    <v-dialog v-model="fmDialog" max-width="500" persistent>
      <v-card class="elevation-8">
        <v-card-title class="d-flex align-center pa-4">
          <v-icon class="mr-2" size="small">mdi-flash</v-icon>
          <span class="text-subtitle-1 font-weight-medium">{{
            $t('layout.dialogs.indexService.title')
          }}</span>
        </v-card-title>

        <v-card-text class="pa-4">
          <div class="mb-3">
            <v-chip
              :color="fmHttpChipColor"
              :prepend-icon="fmHttpChipIcon"
              variant="flat"
              size="small"
              class="mb-2"
            >
              {{ fmHttpHealthState }}
            </v-chip>
          </div>

          <p v-if="serviceActionError || fmHealthError" role="alert" class="workspace-health-error mb-3">
            {{ serviceActionError || fmHealthError }}
          </p>
          <v-alert type="info" variant="tonal" class="mb-3 text-caption" density="compact">
            {{ $t('layout.dialogs.indexService.desc') }}
          </v-alert>

          <div class="d-flex flex-column gap-2">
            <v-btn
              color="success"
              variant="outlined"
              size="small"
              :disabled="isTogglingFm || fmHttpHealthState === '已启动'"
              :loading="isTogglingFm && fmHttpHealthState !== '已启动'"
              prepend-icon="mdi-play"
              block
              class="text-caption"
              @click="handleFmService('start')"
            >
              {{ $t('layout.dialogs.indexService.start') }}
            </v-btn>

            <v-btn
              color="error"
              variant="outlined"
              size="small"
              :disabled="isTogglingFm || fmHttpHealthState === '已关闭'"
              :loading="isTogglingFm && fmHttpHealthState !== '已关闭'"
              prepend-icon="mdi-stop"
              block
              class="text-caption"
              @click="handleFmService('stop')"
            >
              {{ $t('layout.dialogs.indexService.stop') }}
            </v-btn>

            <v-btn
              color="warning"
              variant="outlined"
              size="small"
              :disabled="isRestarting"
              prepend-icon="mdi-restart"
              block
              class="text-caption"
              @click="handleRestartService('fm')"
            >
              {{ $t('layout.dialogs.indexService.restart') }}
            </v-btn>
          </div>
        </v-card-text>

        <v-card-actions class="pa-4 pt-0">
          <v-spacer></v-spacer>
          <v-btn
            color="grey"
            variant="text"
            size="small"
            class="text-caption"
            :disabled="isTogglingFm"
            @click="fmDialog = false"
          >
            {{ $t('layout.dialogs.common.close') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 重启服务进度对话框（Ant Design） -->
    <a-modal
      v-model:open="showRestartDialog"
      :closable="false"
      :mask-closable="false"
      :footer="null"
      width="720px"
    >
      <template #title>
        <div class="d-flex align-center">
          <SyncOutlined style="color: #1677ff" class="mr-2" />
          {{ getRestartTitle() }}
        </div>
      </template>

      <div class="mb-3 text-caption">
        {{ getRestartDescription() }}
      </div>

      <a-steps direction="vertical" size="small">
        <a-step
          v-for="step in restartProgress"
          :key="step.step"
          :title="`${step.step}. ${step.text}`"
          :status="antStepStatusMap[step.status]"
        >
          <template #icon>
            <LoadingOutlined v-if="step.status === 'running'" />
            <CheckCircleTwoTone v-else-if="step.status === 'completed'" two-tone-color="#52c41a" />
            <CloseCircleTwoTone v-else-if="step.status === 'error'" two-tone-color="#ff4d4f" />
            <span
              v-else
              style="
                display: inline-block;
                width: 14px;
                height: 14px;
                border: 1px solid #d9d9d9;
                border-radius: 50%;
              "
            ></span>
          </template>
        </a-step>
      </a-steps>

      <!-- 服务日志显示区域 -->
      <div v-if="showServiceLogs && serviceLogs.length > 0" class="service-logs-container mt-3">
        <div class="service-logs-header">
          <span class="service-logs-title">{{ $t('layout.dialogs.restart.serviceLogs') }}</span>
          <a-tag
            :color="serviceLogListening ? 'success' : 'default'"
            class="ml-2"
            style="height: 18px; line-height: 18px"
          >
            {{
              serviceLogListening
                ? $t('layout.dialogs.restart.listening')
                : $t('layout.dialogs.restart.stopped')
            }}
          </a-tag>
        </div>
        <div class="service-logs-content">
          <div
            v-for="log in serviceLogs"
            :key="log.id"
            class="service-log-entry"
            :class="`log-${log.type}`"
          >
            <span class="log-time">{{ formatLogTime(log.timestamp) }}</span>
            <span
              class="log-icon"
              :style="{
                color:
                  log.type === 'error' ? '#ff4d4f' : log.type === 'success' ? '#52c41a' : '#1677ff'
              }"
              >●</span
            >
            <span class="log-message">{{ log.message }}</span>
          </div>
        </div>
      </div>

      <div class="mt-3">
        <a-progress
          :percent="restartPercent"
          :status="restartHasError ? 'exception' : isRestarting ? 'active' : 'normal'"
        />
      </div>

      <div v-if="!isRestarting" style="text-align: right; margin-top: 8px">
        <a-button type="link" @click="showRestartDialog = false">{{
          $t('layout.dialogs.common.close')
        }}</a-button>
      </div>
    </a-modal>
    <!-- 日志控制台（spec-004 T10：底部 panel + 三维过滤 + 虚拟滚动） -->
    <LogConsole
      v-model="showLogConsole"
      :logs="serviceLogs"
      :max-logs="maxServiceLogEntries"
      :is-listening="serviceLogListening"
      @add-log="addServiceLogEntry"
      @remove-oldest-log="removeOldestServiceLog"
      @clear-logs="clearServiceLogs"
      @toggle-listening="toggleServiceLogListening"
    />

    <!-- 导入索引确认弹窗 -->
    <v-dialog :key="'import-' + dialogNonce" v-model="importDialog" max-width="600px" persistent>
      <v-card>
        <v-card-title class="d-flex align-center pa-4">
          <v-icon class="mr-2" color="primary">mdi-download</v-icon>
          <span class="text-h6">{{ $t('layout.dialogs.import.title') }}</span>
        </v-card-title>

        <v-card-text v-if="operationData" class="pa-4">
          <div class="mb-4">
            <v-alert type="info" variant="tonal" density="compact" class="mb-3">
              {{ $t('layout.dialogs.import.detected') }}
            </v-alert>

            <div class="mb-3">
              <strong>{{ $t('layout.dialogs.import.repoUrl') }}：</strong>
              <v-chip color="primary" variant="outlined" size="small" class="ml-2">
                {{ operationData.github }}
              </v-chip>
            </div>

            <div class="mb-3">
              <strong>{{ $t('layout.dialogs.import.file') }}：</strong>
              <v-chip color="secondary" variant="outlined" size="small" class="ml-2">
                {{ operationData.filename }}
              </v-chip>
            </div>

            <div class="mb-3">
              <strong>{{ $t('layout.dialogs.clone.branch') }}：</strong>
              {{ operationData.branch || $t('layout.dialogs.import.unknownBranch') }}
            </div>
            <v-alert type="warning" variant="tonal" density="compact" class="mb-3">
              <strong>{{ $t('layout.dialogs.import.warningLabel') }}</strong
              >{{ $t('layout.dialogs.import.warningBody') }}
            </v-alert>
          </div>
        </v-card-text>

        <v-card-actions class="pa-4 pt-0">
          <v-spacer></v-spacer>
          <v-btn color="grey" variant="text" size="small" @click="cancelImportOperation">
            {{ $t('layout.dialogs.common.cancel') }}
          </v-btn>
          <v-btn color="primary" variant="elevated" size="small" @click="confirmImportOperation">
            {{ $t('layout.dialogs.import.confirm') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 克隆仓库确认弹窗 -->
    <v-dialog :key="'clone-' + dialogNonce" v-model="cloneDialog" max-width="600px" persistent>
      <v-card>
        <v-card-title class="d-flex align-center pa-4">
          <v-icon class="mr-2" color="success">mdi-git</v-icon>
          <span class="text-h6">{{ $t('layout.dialogs.clone.title') }}</span>
        </v-card-title>

        <v-card-text v-if="operationData" class="pa-4">
          <div class="mb-4">
            <v-alert type="info" variant="tonal" density="compact" class="mb-3">
              {{ $t('layout.dialogs.clone.detected') }}
            </v-alert>

            <div class="mb-3">
              <strong>{{ $t('layout.dialogs.clone.repoUrl') }}：</strong>
              <v-chip color="primary" variant="outlined" size="small" class="ml-2">
                {{ operationData.github }}
              </v-chip>
            </div>

            <div class="mb-3">
              <strong>{{ $t('layout.dialogs.clone.repoName') }}：</strong>
              <v-chip color="secondary" variant="outlined" size="small" class="ml-2">
                {{ operationData.owner }}/{{ operationData.repo }}
              </v-chip>
            </div>

            <div class="mb-3">
              <strong>{{ $t('layout.dialogs.clone.branch') }}：</strong>
              <v-chip color="info" variant="outlined" size="small" class="ml-2">
                {{ operationData.branch || 'main' }}
              </v-chip>
            </div>

            <div v-if="operationData.description" class="mb-3">
              <strong>{{ $t('layout.dialogs.clone.description') }}：</strong>
              <p class="text-body-2 mt-1">{{ operationData.description }}</p>
            </div>

            <!-- 路径选择选项 -->
            <div class="mb-3">
              <v-radio-group v-model="cloneMode" inline>
                <v-radio :label="$t('layout.dialogs.clone.modeQuick')" value="quick"></v-radio>
                <v-radio :label="$t('layout.dialogs.clone.modeCustom')" value="custom"></v-radio>
              </v-radio-group>
            </div>

            <!-- 默认路径显示 -->
            <div v-if="cloneMode === 'quick'" class="mb-2">
              <p class="text-body-2 text-grey-600">
                <strong>{{ $t('layout.dialogs.clone.localPath') }}：</strong>
                {{ getDefaultClonePathDisplay() }}/githave/{{ operationData.repo }}
              </p>
            </div>

            <!-- 自定义目录选择 -->
            <div v-if="cloneMode === 'custom'" class="mb-2">
              <v-text-field
                v-model="customClonePath"
                :label="$t('layout.dialogs.clone.chooseDir')"
                readonly
                variant="outlined"
                density="compact"
                append-inner-icon="mdi-folder-open"
                :placeholder="$t('layout.dialogs.clone.clickToChoose')"
                @click:append-inner="selectCloneDirectory"
                @click="selectCloneDirectory"
              ></v-text-field>
              <p v-if="customClonePath" class="text-body-2 text-grey-600 mt-1">
                <strong>{{ $t('layout.dialogs.clone.fullPath') }}：</strong>
                {{ customClonePath }}/{{ operationData.repo }}
              </p>
            </div>
          </div>
        </v-card-text>

        <v-card-actions class="pa-4 pt-0">
          <v-spacer></v-spacer>
          <v-btn color="grey" variant="text" size="small" @click="cancelCloneOperation">
            {{ $t('layout.dialogs.common.cancel') }}
          </v-btn>
          <v-btn color="success" variant="elevated" size="small" @click="confirmCloneOperation">
            {{ $t('layout.dialogs.clone.confirm') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 操作进度弹窗 -->
    <v-dialog v-model="operationProgress" max-width="500px" persistent>
      <v-card>
        <v-card-title class="d-flex align-center pa-4">
          <v-icon class="mr-2" color="primary">mdi-progress-clock</v-icon>
          <span class="text-h6">{{ $t('layout.dialogs.progress.title') }}</span>
        </v-card-title>

        <v-card-text class="pa-4">
          <div class="text-center mb-4">
            <p class="text-body-1 mb-3">{{ progressText }}</p>
            <v-progress-circular
              v-if="isIndexImportOperation"
              indeterminate
              size="32"
              color="primary"
            ></v-progress-circular>
            <template v-else>
              <v-progress-linear
                :model-value="progressValue"
                color="primary"
                height="8"
                rounded
              ></v-progress-linear>
              <p class="text-caption mt-2">{{ progressValue }}%</p>
            </template>

            <!-- 网络速度显示 -->
            <div v-if="networkSpeed.show" class="mt-3 pa-2 bg-grey-lighten-5 rounded">
              <div class="d-flex justify-space-between align-center mb-1">
                <span class="text-caption text-grey-darken-1">
                  <v-icon size="small" class="mr-1">mdi-download</v-icon>
                  {{ $t('layout.dialogs.progress.downloadSpeed') }}
                </span>
                <span class="text-caption font-weight-bold text-primary">
                  {{ networkSpeed.downloadSpeedFormatted }}
                </span>
              </div>
              <div class="text-center mt-1">
                <span class="text-caption text-grey-darken-2">
                  {{ $t('layout.dialogs.progress.networkInterface') }}: {{ networkSpeed.interface }}
                </span>
              </div>
            </div>
          </div>
        </v-card-text>

        <v-card-actions class="pa-4 pt-0">
          <v-spacer></v-spacer>
          <v-btn color="grey" variant="text" size="small" @click="hideProgressDialog">
            <v-icon left size="small">mdi-eye-off</v-icon>
            {{ $t('layout.dialogs.progress.hideBackground') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 重复克隆确认弹窗 -->
    <v-dialog v-model="duplicateCloneDialog" max-width="500px" persistent>
      <v-card>
        <v-card-title class="d-flex align-center pa-4">
          <v-icon class="mr-2" color="warning">mdi-alert</v-icon>
          <span class="text-h6">{{ $t('layout.dialogs.duplicate.title') }}</span>
        </v-card-title>

        <v-card-text v-if="operationData" class="pa-4">
          <v-alert type="warning" variant="tonal" density="compact" class="mb-3">
            {{ $t('layout.dialogs.duplicate.alreadyCloned', { url: operationData.github }) }}
          </v-alert>
          <p class="text-body-1">{{ $t('layout.dialogs.duplicate.addOne') }}</p>
        </v-card-text>

        <v-card-actions class="pa-4 pt-0">
          <v-spacer></v-spacer>
          <v-btn color="grey" variant="text" size="small" @click="cancelDuplicateClone">
            {{ $t('layout.dialogs.common.cancel') }}
          </v-btn>
          <v-btn color="warning" variant="elevated" size="small" @click="confirmDuplicateClone">
            {{ $t('layout.dialogs.duplicate.confirm') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 仓库选择弹窗 -->
    <v-dialog
      :key="'repo-select-' + dialogNonce"
      v-model="repoSelectionDialog"
      max-width="600px"
      persistent
    >
      <v-card>
        <v-card-title class="d-flex align-center pa-4">
          <v-icon class="mr-2" color="primary">mdi-source-repository</v-icon>
          <span class="text-h6">{{ $t('layout.dialogs.repoSelect.title') }}</span>
        </v-card-title>

        <v-card-text class="pa-4">
          <v-alert type="info" variant="tonal" density="compact" class="mb-3">
            {{ $t('layout.dialogs.repoSelect.alert') }}
          </v-alert>

          <v-radio-group v-model="selectedRepo">
            <v-radio v-for="repo in duplicateRepos" :key="repo.id" :value="repo" class="mb-2">
              <template #label>
                <div class="d-flex flex-column">
                  <span class="font-weight-medium">{{ repo.name }}</span>
                  <span class="text-caption text-grey"
                    >{{ $t('layout.dialogs.repoSelect.id') }}: {{ repo.id }} |
                    {{ $t('layout.dialogs.repoSelect.path') }}: {{ repo.local_path }}</span
                  >
                  <span class="text-caption text-grey"
                    >{{ $t('layout.dialogs.repoSelect.createdAt') }}:
                    {{ new Date(repo.created_at).toLocaleString() }} |
                    {{ $t('layout.dialogs.repoSelect.description') }}：{{
                      omitDesc(repo.desc, 20)
                    }}</span
                  >
                </div>
              </template>
            </v-radio>
          </v-radio-group>
        </v-card-text>

        <v-card-actions class="pa-4 pt-0">
          <v-spacer></v-spacer>
          <v-btn color="grey" variant="text" size="small" @click="cancelRepoSelection">
            {{ $t('layout.dialogs.common.cancel') }}
          </v-btn>
          <v-btn
            color="primary"
            variant="elevated"
            size="small"
            :disabled="!selectedRepo"
            @click="confirmRepoSelection"
          >
            {{ $t('layout.dialogs.repoSelect.confirm') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 自动更新弹窗 -->
    <v-dialog v-model="showUpdateDialog" max-width="500px" persistent>
      <v-card>
        <v-card-title class="d-flex align-center pa-4">
          <v-icon class="mr-2" color="primary">mdi-cloud-download</v-icon>
          <span class="text-h6">发现新版本 {{ updateInfo?.version }}</span>
        </v-card-title>

        <v-card-text class="pa-4">
          <div class="mb-4">
            <div class="text-subtitle-2 mb-2">更新内容：</div>
            <div
              v-if="updateInfo?.releaseNotes"
              class="text-body-2 bg-grey-lighten-4 pa-3 rounded overflow-y-auto"
              style="max-height: 200px; white-space: pre-wrap"
              v-html="
                typeof updateInfo.releaseNotes === 'string'
                  ? updateInfo.releaseNotes
                  : updateInfo.releaseNotes.map((n) => n.note).join('\n')
              "
            ></div>
            <div v-else class="text-body-2 text-grey">暂无更新日志</div>
          </div>

          <v-alert v-if="isMacPlatform" type="info" variant="tonal" density="compact" class="mb-4">
            macOS 将下载与你的处理器匹配的 DMG。下载完成后会打开安装包，请完全退出
            GitHave，再将新版本拖入 Applications 覆盖。
          </v-alert>

          <v-alert v-if="updateError" type="error" variant="tonal" density="compact" class="mb-4">
            {{ updateError }}
          </v-alert>

          <div v-if="isDownloading || isUpdateDownloaded" class="mb-2">
            <div class="d-flex justify-space-between mb-1">
              <span class="text-caption">{{ isUpdateDownloaded ? '下载完成' : '下载中...' }}</span>
              <span class="text-caption">{{ downloadProgress.toFixed(1) }}%</span>
            </div>
            <v-progress-linear
              :model-value="downloadProgress"
              color="primary"
              height="8"
              rounded
              striped
              :active="isDownloading"
            ></v-progress-linear>
          </div>
        </v-card-text>

        <v-card-actions class="pa-4 pt-0">
          <v-btn
            color="error"
            variant="text"
            size="small"
            @click="ignoreUpdate"
            :disabled="isDownloading"
          >
            这个版本不再提醒
          </v-btn>
          <v-spacer></v-spacer>
          <v-btn
            color="grey"
            variant="text"
            size="small"
            @click="showUpdateDialog = false"
            :disabled="isDownloading"
          >
            下次再提醒
          </v-btn>
          <v-btn
            v-if="!isDownloading && !isUpdateDownloaded"
            color="primary"
            variant="elevated"
            size="small"
            @click="startDownload"
          >
            {{ isMacPlatform ? '下载 Mac 安装包' : '立即更新' }}
          </v-btn>
          <v-btn
            v-if="isDownloading && isMacPlatform"
            color="warning"
            variant="text"
            size="small"
            @click="cancelUpdateDownload"
          >
            取消下载
          </v-btn>
          <v-btn
            v-if="updateError && isMacPlatform && !isDownloading"
            color="grey"
            variant="text"
            size="small"
            @click="openMacReleasePage"
          >
            浏览器下载
          </v-btn>
          <v-btn
            v-if="isUpdateDownloaded && isMacPlatform"
            color="grey"
            variant="text"
            size="small"
            @click="showMacUpdateInFolder"
          >
            在 Finder 中显示
          </v-btn>
          <v-btn
            v-if="isUpdateDownloaded && isMacPlatform"
            color="success"
            variant="elevated"
            size="small"
            @click="openMacUpdateAndQuit"
          >
            打开安装包并退出
          </v-btn>
          <v-btn
            v-if="isUpdateDownloaded && !isMacPlatform"
            color="success"
            variant="elevated"
            size="small"
            @click="quitInstall"
          >
            重启并安装
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-app>
</template>

<script>
import _ from 'lodash'
import { readBearerOrEmpty } from '../utils/authHeader.js'
import bannerSrc from '../assets/banner_v3_low.png'
import titleSrc from '../assets/title.svg'
import titleNSrc from '../assets/title-night.svg'
import { defineAsyncComponent } from 'vue'
import { RouterView } from 'vue-router'
import { useAppStyle, APP_STYLES } from '../theme/appStyle.js'
import WorkspaceNavigation from '../views3/workspace/WorkspaceNavigation.vue'
import WorkspaceSearch from '../views3/workspace/WorkspaceSearch.vue'
import { createWorkspace, readIndexStatus, serviceHealth, workspaceKey, workspaceTarget } from '../views3/workspace/workspace.js'
import LogConsole from './LogConsole.vue'
import ProxyStatus from './ProxyStatus.vue'
import {
  SyncOutlined,
  LoadingOutlined,
  CheckCircleTwoTone,
  CloseCircleTwoTone
} from '@ant-design/icons-vue'
import { omit } from '../service/str'

const WORKSPACE_TAB_MIME = 'application/x-githave-workspace-tab'
const WORKSPACE_TAB_TEXT_PREFIX = 'githave-workspace-tab:'

const PaperclipVirtualTerminal = defineAsyncComponent(() => import('./VirtualTerminal.vue'))
const PaperclipFileBrowser = defineAsyncComponent(() => import('../views3/FileBrowser.vue'))
const PaperclipReview = defineAsyncComponent(() => import('../views3/PaperclipReview.vue'))

const PAPERCLIP_RESOURCE_INTENTS = Object.freeze({
  'terminal.pending': Object.freeze({
    kind: 'terminal',
    component: 'VirtualTerminal',
    icon: 'mdi-console-line',
    title: 'Agent 终端'
  }),
  'file.readonly': Object.freeze({
    kind: 'file',
    component: 'FileBrowser',
    icon: 'mdi-file-eye-outline',
    title: 'Agent 文件'
  }),
  'review.open': Object.freeze({
    kind: 'review',
    component: 'PaperclipReview',
    icon: 'mdi-file-document-check-outline',
    title: 'Agent 审查'
  })
})
const PAPERCLIP_HOST_INTENTS = new Set([
  'terminal.pending',
  'file.readonly',
  'review.open',
  'tab.focus',
  'notify',
  'tab.state'
])
const PAPERCLIP_ENTITY_ID_KEYS = Object.freeze([
  'companyId',
  'fileId',
  'issueId',
  'projectId',
  'runId',
  'snapshotRequestId',
  'workspaceId'
])
const PAPERCLIP_COMMON_INTENT_KEYS = Object.freeze([
  'entityIds',
  'eventId',
  'generation',
  'instanceId',
  'intent',
  'revision'
])
const PAPERCLIP_HOST_INTENT_KEYS = Object.freeze({
  'terminal.pending': Object.freeze(
    [...PAPERCLIP_COMMON_INTENT_KEYS, 'activationControlId', 'launchGrantId'].sort()
  ),
  'file.readonly': Object.freeze([...PAPERCLIP_COMMON_INTENT_KEYS, 'launchGrantId'].sort()),
  'review.open': Object.freeze([...PAPERCLIP_COMMON_INTENT_KEYS, 'launchGrantId'].sort()),
  'tab.focus': Object.freeze([...PAPERCLIP_COMMON_INTENT_KEYS].sort()),
  notify: Object.freeze([...PAPERCLIP_COMMON_INTENT_KEYS].sort()),
  'tab.state': Object.freeze([...PAPERCLIP_COMMON_INTENT_KEYS].sort())
})

function isPaperclipRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function isPaperclipId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)
}

const normalizeApiUrl = (url) => {
  if (!url) return url
  return url.replace(/^http:\/\/(api\.githave\.com)/i, 'https://$1')
}

export default {
  name: 'MainLayout',
  components: {
    RouterView,
    WorkspaceNavigation,
    WorkspaceSearch,
    VirtualTerminal: PaperclipVirtualTerminal,
    FileBrowser: PaperclipFileBrowser,
    PaperclipReview,
    LogConsole,
    ProxyStatus,
    SyncOutlined,
    LoadingOutlined,
    CheckCircleTwoTone,
    CloseCircleTwoTone
  },
  setup() {
    const { appStyle } = useAppStyle()
    return { appStyle, projects: createWorkspace() }
  },
  provide() {
    const layout = this
    return {
      [workspaceKey]: {
        state: this.projects,
        open: this.openWorkspace,
        guide: this.openGuide,
        resume: this.resumeWorkspacePage,
        search: () => this.$refs.workspaceSearch?.open(),
        get tools() { return layout.workspaceTools },
        get pages() { return layout.workspacePages },
        get error() { return layout.appHealthError },
        get core() { return layout.appHealthState },
        get setupNeeded() { return layout.healthState === 'no' },
        get indexError() { return layout.fmHealthError },
        get index() { return layout.fmHttpHealthState },
        get hasPlan() { return layout.openTabs.some(tab => tab.id === 'paperclip') },
        services: () => { layout.showTools = true }
      }
    }
  },
  data() {
    return {
      navPreference: null,
      showTools: false,
      layoutDisposed: false,
      protocolUrlRemover: null,
      appHealthError: '',
      serviceActionError: '',
      fmHealthError: '',
      isTogglingApp: false, // 核心服务按钮防连点
      isTogglingFm: false, // 索引服务按钮防连点
      isCompactMode: true, // 紧凑模式开关
      // 标签页管理
      openTabs: [], // 打开的标签页列表
      lastNavigatedTabId: null, // 记录最近一次导航的标签ID，用于重复路由时定位激活标签
      draggingTabIndex: null, // 当前正在拖拽的标签索引
      draggingTransferId: null,
      pendingTabTransfers: new Map(),
      lastTabDragPoint: null,
      tabDragWasOutsideToolbar: false,
      workspaceTabSessionId: 'main',
      isPrimaryWorkspaceWindow: true,
      workspaceTabTransferCompletedRemover: null,
      tabTitleUnwatch: null,
      tabsCanScrollPrev: false,
      tabsCanScrollNext: false,
      activeTabIndex: 0, // 当前激活的标签页索引
      planNavigationId: 0,
      tabIdCounter: 0, // 标签页ID计数器
      isTabSwitching: false, // 标签页切换loading状态
      // 健康状态枚举：支持 "正在重启"、"已关闭"、"已启动"
      toggleAppTip: '强制关闭核心服务',
      appHealthState: '正在重启',
      fmHttpHealthState: '正在重启',
      fmHttpToggleTip: '强制关闭索引服务',
      bannerSrc,
      titleSrc,
      titleNSrc,
      drawer: true,
      // 重启服务相关
      isRestarting: false, // 是否正在重启服务
      showRestartDialog: false, // 显示重启进度对话框
      restartType: '', // 重启类型：'core'、'fm'、'both'
      restartProgress: [
        { step: 1, text: '停止服务', status: 'pending' },
        { step: 2, text: '冷却等待', status: 'pending' },
        { step: 3, text: '启动服务', status: 'pending' },
        { step: 4, text: '状态检测', status: 'pending' },
        { step: 5, text: '完成', status: 'pending' }
      ],
      // 服务日志相关
      maxServiceLogEntries: 6000,
      showServiceLogs: false,
      serviceLogListening: false,
      navItems: [
        { title: '快速开始', titleKey: 'layout.menu.start', to: '/start', icon: 'mdi-home' },
        {
          id: 'paperclip',
          title: 'Agent 工作台',
          to: '/paperclip',
          icon: 'mdi-robot-industrial-outline'
        },
        {
          title: '代码视窗',
          titleKey: 'layout.menu.finder',
          to: '/finder',
          icon: 'mdi-code-block-tags'
        },
        {
          title: '脉络感知',
          titleKey: 'layout.menu.moduleGraphs',
          to: '/module-graphs',
          icon: 'mdi-chart-bar-stacked'
        },
        { title: '空间透镜', titleKey: 'layout.menu.space', to: '/space', icon: 'mdi-telescope' },
        {
          title: '深度搜索',
          titleKey: 'layout.menu.search',
          to: '/search',
          icon: 'mdi-book-search'
        },
        {
          title: '文件枢纽',
          titleKey: 'layout.menu.report',
          to: '/report',
          icon: 'mdi-microsoft-word'
        },
        {
          title: '提交审查',
          titleKey: 'layout.menu.commitsHistory',
          to: '/commits/history',
          icon: 'mdi-github'
        },
        {
          title: '配置管理',
          titleKey: 'layout.menu.configGroup',
          icon: 'mdi-cogs',
          expanded: false,
          children: [
            { title: '仓库', titleKey: 'layout.menu.repo', to: '/repo', icon: 'mdi-github' },
            {
              title: '上下文索引',
              titleKey: 'layout.menu.scan',
              to: '/scan',
              icon: 'mdi-credit-card-scan'
            },
            {
              title: '模型与环境',
              titleKey: 'layout.menu.model',
              to: '/model',
              icon: 'mdi-cards-playing-club-multiple-outline'
            },
            {
              title: '智能体',
              titleKey: 'layout.menu.agent',
              to: '/agent',
              icon: 'mdi-robot-happy-outline'
            },
            {
              title: 'Agent 运行环境',
              titleKey: 'layout.menu.agentRuntimes',
              to: '/agent-runtimes',
              icon: 'mdi-console-network-outline'
            },
            { title: '消息推送', titleKey: 'layout.menu.sender', to: '/sender', icon: 'mdi-robot' }
          ]
        }
      ],
      isDark: false,
      healthInterval: null,
      // —— 环境检测状态 ——
      ollamaInstalled: false,
      ollamaRunning: false,
      ollamaPid: null,
      pythonInstalled: false,
      pandocInstalled: false,
      gitInstalled: false,
      attemptedStart: false,
      healthState: 'ing',
      showConfigSnackbar: false, // 控制提示气泡显示
      coreDialog: false,
      fmDialog: false,
      // 导航历史相关
      navigationHistory: [], // 导航历史记录
      currentHistoryIndex: -1, // 当前历史索引
      // 服务准备状态
      servicesReady: false, // 核心和索引服务是否都已启动
      // 服务日志相关
      serviceLogs: [], // 服务启动日志
      serviceLogListener: null, // service-log 通道清理函数（spawnAndTrack 子进程 stdio）
      winstonLogListener: null, // winston-log 通道清理函数（electron 主进程）
      childProcessLogListener: null, // child-process-log 通道清理函数（fm / botgo 实时）
      maxLogEntries: 50, // 最大日志条目数
      showLogConsole: false, // 控制日志控制台显示
      // 协议操作弹窗相关
      importDialog: false, // 导入索引确认弹窗
      cloneDialog: false, // 克隆仓库确认弹窗
      operationData: null, // 当前操作数据
      operationProgress: false, // 操作进度弹窗
      progressText: '正在处理...',
      progressValue: 0,
      // 重复仓库处理弹窗
      duplicateCloneDialog: false, // 重复克隆确认弹窗
      repoSelectionDialog: false, // 仓库选择弹窗
      duplicateRepos: [], // 重复的仓库列表
      selectedRepo: null, // 用户选择的仓库
      // 克隆路径选择
      cloneMode: 'quick', // 'quick' 或 'custom'
      customClonePath: '', // 自定义克隆路径
      // 网络速度监控
      networkSpeed: {
        show: false,
        downloadSpeed: 0,
        uploadSpeed: 0,
        downloadSpeedFormatted: '0 B/s',
        uploadSpeedFormatted: '0 B/s',
        interface: ''
      },
      // 弹窗强制重挂载计数器
      dialogNonce: 0,
      // 标签页会话缓存相关
      sessionSaveTimer: null,
      lastSaveData: null,
      // 标签页状态缓存
      tabStates: new Map(), // 存储每个标签页的状态数据
      // 自动更新相关
      updateAvailable: false,
      updateInfo: null,
      showUpdateDialog: false,
      isDownloading: false,
      isUpdateDownloaded: false,
      downloadProgress: 0,
      updateError: '',
      updateListenerRemover: null,
      downloadProgressRemover: null,
      updateDownloadedRemover: null,
      lastProgressLog: -1
    }
  },
  computed: {
    paper() {
      return this.appStyle === APP_STYLES.ART
    },
    expandedNav() {
      return this.navPreference ?? (this.$vuetify.display.width >= 1024 && !['finder','paperclip'].includes(this.$route.name))
    },
    workspaceTools() {
      const icons = {
        '/start': 'mdi-view-dashboard-outline', '/paperclip': 'mdi-vector-polyline',
        '/finder': 'mdi-file-code-outline', '/module-graphs': 'mdi-file-tree-outline',
        '/search': 'mdi-magnify', '/commits/history': 'mdi-source-branch',
        '/repo': 'mdi-database-outline', '/scan': 'mdi-database-search-outline',
        '/report': 'mdi-file-document-multiple-outline', '/model': 'mdi-tune-variant'
      }
      return this.addableTabItems.map(item => ({...item, name: this.getNavTitle(item), icon: icons[item.to] || item.icon}))
    },
    workspacePages() {
      return this.openTabs.filter(tab => !tab.paperclipResourceKind && tab.to !== '/start' && tab.to !== '/')
        .map(tab => ({ id: tab.id, title: this.getTabTitle(tab), icon: tab.icon, finder: /^\/finder(?:\/|$)/.test(tab.to) }))
    },
    workspaceAvailable() {
      return this.paper && this.appHealthState === '已启动'
    },
    addableTabItems() {
      return this.navItems.flatMap((item) => item.children || [item]).filter((item) => item.to)
    },
    isMacPlatform() {
      return window.electron?.platform === 'darwin'
    },
    canGoBack() {
      const tab = this.openTabs[this.activeTabIndex]
      if (!tab || !tab.history) return false
      return tab.history.index > 0
    },
    canGoForward() {
      const tab = this.openTabs[this.activeTabIndex]
      if (!tab || !tab.history) return false
      return tab.history.index < tab.history.stack.length - 1
    },
    // Paperclip 必须在 activeTabIndex 先变、路由后变的标签切换窗口内保持同一实例。
    // 否则旧 /paperclip Component 会被销毁后假重建一次，触发悬挂的 mount/dispose 链。
    viewCacheKey() {
      const routeKey = this.$route.fullPath || this.$route.path
      if (this.$route.path === '/paperclip') return `paperclip:${routeKey}`
      const tabId = this.openTabs[this.activeTabIndex]?.id || 0
      return `${tabId}:${routeKey}`
    },
    activePaperclipResourceTab() {
      const tab = this.openTabs[this.activeTabIndex]
      return tab?.paperclipResourceKind ? tab : null
    },
    activePaperclipTerminalWaiting() {
      const tab = this.activePaperclipResourceTab
      return (
        tab?.paperclipResourceKind === 'terminal' &&
        tab.paperclipResourceState === 'waiting-for-user'
      )
    },
    activePaperclipActivationControlId() {
      return this.activePaperclipTerminalWaiting
        ? this.activePaperclipResourceTab.paperclipGrant.activationControlId
        : undefined
    },
    activePaperclipResourceComponent() {
      const tab = this.activePaperclipResourceTab
      if (!tab || tab.paperclipResourceState !== 'ready') return null
      return ['VirtualTerminal', 'FileBrowser', 'PaperclipReview'].includes(
        tab.paperclipResourceComponent
      )
        ? tab.paperclipResourceComponent
        : null
    },
    activePaperclipResourcePending() {
      const tab = this.activePaperclipResourceTab
      return (
        Boolean(tab) &&
        tab.paperclipResourceState !== 'ready' &&
        tab.paperclipResourceState !== 'waiting-for-user'
      )
    },
    activePaperclipResourceSessionId() {
      const identifier =
        this.activePaperclipResourceTab?.paperclipResourceSession?.resourceSessionId
      return isPaperclipId(identifier) ? identifier : undefined
    },
    antStepStatusMap() {
      return { pending: 'wait', running: 'process', completed: 'finish', error: 'error' }
    },
    restartHasError() {
      return this.restartProgress.some((s) => s.status === 'error')
    },
    restartPercent() {
      const total = this.restartProgress.length || 1
      const done = this.restartProgress.filter((s) => s.status === 'completed').length
      const running = this.restartProgress.some((s) => s.status === 'running')
      let pct = Math.round((done / total) * 100)
      if (running && pct < 95) pct += 5
      return Math.min(pct, 100)
    },
    isWindows() {
      return navigator.platform.indexOf('Win') > -1
    },
    isMacOS() {
      return navigator.platform.indexOf('Mac') > -1
    },
    fmHttpChipColor() {
      if (this.fmHttpHealthState === '正在重启') return 'orange'
      if (this.fmHttpHealthState === '正在启动') return 'blue'
      if (this.fmHttpHealthState === '正在清理端口并重启AI索引') return 'grey'
      else if (this.fmHttpHealthState === '已启动') return 'purple'
      else if (this.fmHttpHealthState === '已关闭') return 'grey'
      else return 'grey'
    },
    fmHttpChipIcon() {
      if (this.fmHttpHealthState === '正在重启') return 'mdi-progress-clock'
      if (this.fmHttpHealthState === '正在启动') return 'mdi-progress-clock'
      if (this.fmHttpHealthState === '正在清理端口并重启AI索引') return 'mdi-progress-clock'
      else if (this.fmHttpHealthState === '已启动') return 'mdi-flash'
      else if (this.fmHttpHealthState === '已关闭') return 'mdi-close-circle'
      else return 'mdi-help-circle'
    },
    currentTitle() {
      return this.$route.meta.title || 'GitHave'
    },
    chipColor() {
      if (this.appHealthState === '正在重启') return 'orange'
      if (this.appHealthState === '正在启动') return 'blue'
      if (this.appHealthState === '正在清理端口并重启核心服务') return 'grey'
      else if (this.appHealthState === '已启动') return 'purple'
      else if (this.appHealthState === '已关闭') return 'grey'
      else return 'grey'
    },
    chipIcon() {
      if (this.appHealthState === '正在重启') return 'mdi-progress-clock'
      if (this.appHealthState === '正在启动') return 'mdi-progress-clock'
      if (this.appHealthState === '正在清理端口并重启核心服务') return 'mdi-progress-clock'
      else if (this.appHealthState === '已启动') return 'mdi-heart-multiple'
      else if (this.appHealthState === '已关闭') return 'mdi-close-circle'
      else return 'mdi-help-circle'
    },
    healthChipColor() {
      if (this.healthState === 'ing') return 'grey'
      else if (this.healthState === 'yes') return 'green'
      else if (this.healthState === 'no') return 'red'
      else return 'grey'
    },
    healthChipIcon() {
      if (this.healthState === 'ing') return 'mdi-progress-clock'
      else if (this.healthState === 'yes') return 'mdi-hospital-box'
      else if (this.healthState === 'no') return 'mdi-close-circle'
      else return 'mdi-help-circle'
    },
    // 判断父级菜单是否应该高亮（当前路由匹配其子菜单时）
    isParentMenuActive() {
      return (item) => {
        if (!item.children) return false
        return item.children.some((child) => this.$route.path === child.to)
      }
    },
    // 判断当前页面是否为独立页面（不需要等待服务启动）
    isStandalonePage() {
      return this.$route.meta && this.$route.meta.standalone
    },
    // 判断当前路由是否需要绕过加载页面
    isBypassLoadingPage() {
      if (this.appHealthState === '已启动' && ['repo', 'finder', 'model'].includes(this.$route.name)) return true
      const standaloneRoutes = ['/', '/start', '/ide']
      return (
        standaloneRoutes.includes(this.$route.path) || this.$route.meta?.bypassCoreServices === true
      )
    },
    isIndexImportOperation() {
      return this.operationData && this.operationData.route === 'import'
    }
  },
  async created() {
    this.detectSystemTheme()
    this.changeTip(this.appHealthState)
    console.log('初始 appHealthState:', this.appHealthState)

    // 进程启动期就把三路日志监听打开，避免控制台首次打开时空空如也
    // （历史版本只挂前端 IPC listener、未 invoke('start-*-log')，主进程其实从不发送 → 控制台永远没数据）
    this.startServiceLogListening()

    // 立即执行一次服务状态检测
    await this.checkAllServicesStatus()
    if (this.layoutDisposed) return

    // 定时器每 3 秒轮询检测各服务健康状态
    this.healthInterval = setInterval(async () => {
      await this.checkAllServicesStatus()
    }, 3000)

    // 监听自动更新消息
    if (window.electron && window.electron.onUpdateMessage) {
      this.updateListenerRemover = window.electron.onUpdateMessage((data) => {
        console.log('收到更新消息:', data)
        switch (data.type) {
          case 'checking':
            console.log('正在检查更新...')
            break
          case 'updateAva':
            this.updateAvailable = true
            this.updateInfo = data.info
            this.updateError = ''
            this.isUpdateDownloaded = false
            this.downloadProgress = 0
            if (localStorage.getItem('ignoredUpdateVersion') !== data.info.version) {
              this.showUpdateDialog = true
            }
            break
          case 'updateNotAva':
            console.log('当前为最新版本')
            break
          case 'error':
            console.error('更新出错:', data.info)
            this.updateError = data.info?.message || data.text || '检查更新失败'
            break
        }
      })

      if (window.electron.onDownloadProgress) {
        this.downloadProgressRemover = window.electron.onDownloadProgress((progressObj) => {
          const percent = Number(progressObj?.percent || 0)
          this.isDownloading = true
          this.downloadProgress = percent
          const stage = Math.floor(percent / 10)
          if (stage > this.lastProgressLog) {
            this.lastProgressLog = stage
            console.log('下载进度:', `${percent.toFixed(1)}%`)
          }
        })
      }

      if (window.electron.onUpdateDownloaded) {
        this.updateDownloadedRemover = window.electron.onUpdateDownloaded((info) => {
          console.log('更新下载完成:', { version: info?.version })
          this.isDownloading = false
          this.isUpdateDownloaded = true
          this.downloadProgress = 100
          this.updateError = ''
        })
      }

      // 开发环境或打包后检查更新
      setTimeout(() => {
        window.electron.checkUpdate().catch((err) => {
          console.error('检查更新失败:', err)
        })
      }, 5000) // 延迟5秒检查，避免启动时抢占资源
    }
  },
  beforeUnmount() {
    this.layoutDisposed = true
    if (typeof this.protocolUrlRemover === 'function') this.protocolUrlRemover()
    window.removeEventListener('repo-imported', this.refreshWorkspace)
    window.matchMedia('(prefers-color-scheme: dark)').removeEventListener('change', this.detectSystemTheme)
    for (const tab of this.openTabs) {
      this.closePaperclipResourceSession(tab)
    }
    if (this.updateListenerRemover) {
      this.updateListenerRemover()
    }
    if (this.downloadProgressRemover) {
      this.downloadProgressRemover()
    }
    if (this.updateDownloadedRemover) {
      this.updateDownloadedRemover()
    }
    if (this.workspaceTabTransferCompletedRemover) {
      this.workspaceTabTransferCompletedRemover()
      this.workspaceTabTransferCompletedRemover = null
    }
    // 首次跳到引导时可能尚未恢复主窗口会话。
    if (this.openTabs.length || this.$route.name !== 'onboarding') this.saveTabSession()

    // 清理会话保存定时器
    if (this.sessionSaveTimer) {
      clearTimeout(this.sessionSaveTimer)
      this.sessionSaveTimer = null
    }

    if (this.healthInterval) {
      clearInterval(this.healthInterval)
    }
    // 清理服务日志监听器（三路一起清，不调 stop invoke 以免影响其他窗口）
    this._cleanupAllLogListeners()
    // 无需清理 tabTitleUnwatch
    window.removeEventListener('resize', this.updateTabsScrollState)
    window.removeEventListener('tabs:set-title', this.onSetTabTitle)
    window.removeEventListener('addNewTab', this.onAddNewTab)
  },
  methods: {
    toggleWorkspaceNav() {
      this.showTools = false
      this.navPreference = !this.expandedNav
    },
    refreshWorkspace() {
      if (this.workspaceAvailable) return this.projects.refresh()
    },
    resumeWorkspacePage(id) {
      const index = this.openTabs.findIndex(tab => tab.id === id && !tab.paperclipResourceKind)
      if (index < 0) return
      return this.switchToTab(this.openTabs[index])
    },
    openGuide() {
      this.saveTabSession()
      this.$router.push('/onboarding').catch(error => console.warn('[Workspace] Guide navigation failed', error.name))
    },
    openWorkspace(path, repo = this.projects.selected, duplicate = false) {
      const item = this.workspaceTools.find(tool => tool.to === (path === '/repo/local' ? '/repo' : path))
      if (!item || item.disabled) return
      const to = this.$router.resolve(workspaceTarget(path, repo)).fullPath
      if (path === '/paperclip') return this.openTab({ ...item, to })
      const existing = this.openTabs.find(tab => tab.to === to && !tab.paperclipResourceKind)
      if (!duplicate && existing) return this.resumeWorkspacePage(existing.id)
      return this.openTab({ ...item, to })
    },
    isClosedPaperclipHostIntent(intent) {
      if (!isPaperclipRecord(intent) || !PAPERCLIP_HOST_INTENTS.has(intent.intent)) return false
      const expectedKeys = PAPERCLIP_HOST_INTENT_KEYS[intent.intent]
      const actualKeys = Reflect.ownKeys(intent)
      if (
        actualKeys.length !== expectedKeys.length ||
        actualKeys.some((key) => typeof key !== 'string') ||
        actualKeys
          .slice()
          .sort()
          .some((key, index) => key !== expectedKeys[index]) ||
        !isPaperclipId(intent.eventId) ||
        !isPaperclipId(intent.instanceId) ||
        !Number.isSafeInteger(intent.generation) ||
        intent.generation < 1 ||
        !Number.isSafeInteger(intent.revision) ||
        intent.revision < 0 ||
        !isPaperclipRecord(intent.entityIds)
      ) {
        return false
      }
      const entityKeys = Reflect.ownKeys(intent.entityIds)
      if (
        entityKeys.some(
          (key) =>
            typeof key !== 'string' ||
            !PAPERCLIP_ENTITY_ID_KEYS.includes(key) ||
            !isPaperclipId(intent.entityIds[key])
        )
      ) {
        return false
      }
      if (PAPERCLIP_RESOURCE_INTENTS[intent.intent] && !isPaperclipId(intent.launchGrantId)) {
        return false
      }
      return intent.intent !== 'terminal.pending' || isPaperclipId(intent.activationControlId)
    },

    handlePaperclipHostIntent(intent) {
      if (!this.isClosedPaperclipHostIntent(intent)) return
      const resource = PAPERCLIP_RESOURCE_INTENTS[intent.intent]
      if (!resource) {
        this.handlePaperclipTabSignal(intent)
        return
      }
      const tab = this.openPaperclipResourceTab(intent, resource)
      if (resource.kind === 'terminal') return
      void this.redeemPaperclipGrant(tab)
    },

    handlePaperclipTabSignal(intent) {
      const index = this.openTabs.findIndex((tab) => tab.id === 'paperclip')
      if (index < 0) return
      const tab = this.openTabs[index]
      tab.paperclipHostRevision = intent.revision
      tab.paperclipNotice = intent.intent === 'notify'
      if (intent.intent === 'tab.focus') {
        this.activeTabIndex = index
        this.lastNavigatedTabId = tab.id
        this.switchToTab(tab)
      }
    },

    openPaperclipResourceTab(intent, resource) {
      const tabId = `paperclip-resource-${resource.kind}-${intent.launchGrantId}`
      const existingIndex = this.openTabs.findIndex((tab) => tab.id === tabId)
      if (existingIndex >= 0) {
        this.activeTabIndex = existingIndex
        this.lastNavigatedTabId = tabId
        return this.openTabs[existingIndex]
      }
      const paperclipGrant = {
        intent: intent.intent,
        launchGrantId: intent.launchGrantId
      }
      if (resource.kind === 'terminal') {
        paperclipGrant.activationControlId = intent.activationControlId
      }
      const tab = {
        id: tabId,
        title: resource.title,
        to: '/paperclip',
        icon: resource.icon,
        closable: true,
        history: { stack: ['/paperclip'], index: 0 },
        paperclipGrant: Object.freeze(paperclipGrant),
        paperclipResourceComponent: resource.component,
        paperclipResourceKind: resource.kind,
        paperclipResourceSession: null,
        paperclipResourceState: resource.kind === 'terminal' ? 'waiting-for-user' : 'pending'
      }
      this.openTabs.push(tab)
      this.activeTabIndex = this.openTabs.length - 1
      this.lastNavigatedTabId = tab.id
      return tab
    },

    redeemActivePaperclipTerminal() {
      const tab = this.activePaperclipResourceTab
      if (
        !tab ||
        tab.paperclipResourceKind !== 'terminal' ||
        tab.paperclipResourceState !== 'waiting-for-user'
      ) {
        return
      }
      void this.redeemPaperclipGrant(tab)
    },

    async redeemPaperclipGrant(tab) {
      if (
        !tab ||
        !tab.paperclipGrant ||
        !['pending', 'waiting-for-user'].includes(tab.paperclipResourceState) ||
        typeof window.githavePaperclipShell?.redeemLaunchGrant !== 'function'
      ) {
        return
      }
      const priorState = tab.paperclipResourceState
      tab.paperclipResourceState = 'redeeming'
      try {
        const result = await window.githavePaperclipShell.redeemLaunchGrant({
          launchGrantId: tab.paperclipGrant.launchGrantId,
          expectedIntent: tab.paperclipGrant.intent
        })
        const resultKeys = isPaperclipRecord(result) ? Reflect.ownKeys(result).sort() : []
        if (
          resultKeys.length !== 2 ||
          resultKeys[0] !== 'resourceKind' ||
          resultKeys[1] !== 'resourceSessionId' ||
          result.resourceKind !== tab.paperclipResourceKind ||
          !isPaperclipId(result.resourceSessionId)
        ) {
          throw new Error('Paperclip resource grant returned an invalid result')
        }
        tab.paperclipResourceSession = Object.freeze({
          resourceKind: result.resourceKind,
          resourceSessionId: result.resourceSessionId
        })
        tab.paperclipResourceState = 'ready'
      } catch {
        tab.paperclipResourceState =
          priorState === 'waiting-for-user' ? 'waiting-for-user' : 'error'
      }
    },

    closePaperclipResourceSession(tab) {
      const resourceSessionId = tab?.paperclipResourceSession?.resourceSessionId
      if (!isPaperclipId(resourceSessionId)) return
      tab.paperclipResourceSession = null
      tab.paperclipResourceState = 'closed'
      if (typeof window.githavePaperclipResources?.closeSession === 'function') {
        const closing = window.githavePaperclipResources.closeSession({ resourceSessionId })
        void closing.catch(() => undefined)
      }
    },

    // 自动更新相关方法
    async startDownload() {
      try {
        this.isDownloading = true
        this.isUpdateDownloaded = false
        this.updateError = ''
        this.lastProgressLog = -1
        console.log('开始下载更新')
        await window.electron.startDownload()
      } catch (error) {
        console.error('Failed to start download:', error)
        this.isDownloading = false
        this.updateError = error?.message || '更新下载失败，请重试或使用浏览器下载'
      }
    },

    async cancelUpdateDownload() {
      try {
        await window.electron.cancelUpdateDownload()
      } finally {
        this.isDownloading = false
        this.updateError = '下载已取消'
      }
    },

    async showMacUpdateInFolder() {
      try {
        await window.electron.showMacUpdateInFolder()
      } catch (error) {
        this.updateError = error?.message || '无法在 Finder 中显示安装包'
      }
    },

    async openMacReleasePage() {
      try {
        await window.electron.openMacReleasePage()
      } catch (error) {
        this.updateError = error?.message || '无法打开 GitHub Release 下载页面'
      }
    },

    async openMacUpdateAndQuit() {
      try {
        await window.electron.openMacUpdateAndQuit()
      } catch (error) {
        this.updateError = error?.message || '无法打开 DMG 安装包'
      }
    },

    async quitInstall() {
      try {
        const isDev = import.meta.env.MODE === 'development'
        if (isDev) {
          console.warn('开发环境不支持安装更新')
          this.$store?.dispatch('snackbar/showSnackbar', {
            message: '开发环境不支持安装更新，请打包后测试',
            color: 'warning'
          })
          return
        }
        console.log('开始执行重启安装')
        const result = await window.electron.quitInstall()
        if (result?.skipped) {
          console.warn('更新安装已跳过:', result?.reason)
          this.$store?.dispatch('snackbar/showSnackbar', {
            message: '当前环境跳过更新安装',
            color: 'warning'
          })
        }
      } catch (error) {
        console.error('Failed to quit and install:', error)
      }
    },

    ignoreUpdate() {
      if (this.updateInfo && this.updateInfo.version) {
        localStorage.setItem('ignoredUpdateVersion', this.updateInfo.version)
        this.showUpdateDialog = false
      }
    },

    // 接收子页面事件，更新当前活动标签标题
    onSetTabTitle(e) {
      try {
        const title = e?.detail?.title
        if (!title) return
        const active = this.openTabs[this.activeTabIndex]
        if (active) {
          active.title = title
          // 标记该标签具有自定义标题，防止被路由变化覆盖
          active.hasCustomTitle = true

          // 自动保存标签页会话
          this.debouncedSaveTabSession()
        }
      } catch (err) {
        console.warn('更新标签标题失败:', err)
      }
    },

    // 处理新增标签页事件
    onAddNewTab(event) {
      try {
        const { route, title } = event?.detail || {}
        if (!route) {
          console.warn('新增标签页事件缺少路由信息')
          return
        }

        console.log('收到新增标签页事件:', { route, title })

        const existingIndex = this.openTabs.findIndex((tab) => {
          if (tab.to === route) return true
          if (tab.history?.stack?.includes(route)) return true
          return false
        })
        if (existingIndex !== -1) {
          const existingTab = this.openTabs[existingIndex]
          this.activeTabIndex = existingIndex
          this.lastNavigatedTabId = existingTab.id
          const target = existingTab.history?.stack?.[existingTab.history.index] || route
          existingTab.to = target
          this.isTabSwitching = true
          this.$router
            .push(target)
            .then(() => {
              this.$nextTick(() => {
                setTimeout(() => {
                  this.isTabSwitching = false
                  console.log('已存在标签页，切换完成:', existingTab.title)
                }, 100)
              })
            })
            .catch((err) => {
              console.error('切换到已存在标签页失败:', err)
              this.isTabSwitching = false
            })
          this.debouncedSaveTabSession()
          return
        }

        // 显示loading状态
        this.isTabSwitching = true
        console.log('新增标签页 - 显示loading状态')

        // 创建新标签页
        const resolved = this.$router.resolve(route)
        const newTab = {
          id: ++this.tabIdCounter,
          title: title || route,
          titleKey: this.buildTabTitleKeyFromRoute(resolved),
          to: route,
          icon: this.getRouteIcon(route),
          closable: true,
          history: { stack: [route], index: 0 }
        }

        this.openTabs.push(newTab)
        this.activeTabIndex = this.openTabs.length - 1
        this.lastNavigatedTabId = newTab.id

        // 跳转到新页面
        this.$router
          .push(route)
          .then(() => {
            // 路由跳转完成后，等待页面渲染完成再隐藏loading
            this.$nextTick(() => {
              setTimeout(() => {
                this.isTabSwitching = false
                console.log('新增标签页 - 隐藏loading状态')
              }, 100)
            })
          })
          .catch((err) => {
            console.error('新增标签页路由跳转失败:', err)
            this.isTabSwitching = false
          })

        // 自动保存标签页会话
        this.debouncedSaveTabSession()

        console.log('新增标签页成功:', newTab)
      } catch (err) {
        console.error('新增标签页失败:', err)
        this.isTabSwitching = false
      }
    },

    // 根据路由获取对应的图标
    getRouteIcon(route) {
      const routeIconMap = {
        '/paperclip': 'mdi-robot-industrial-outline',
        '/space': 'mdi-telescope',
        '/search': 'mdi-book-search',
        '/report': 'mdi-microsoft-word',
        '/commits/history': 'mdi-github',
        '/finder': 'mdi-code-block-tags',
        '/sender': 'mdi-robot',
        '/model': 'mdi-cards-playing-club-multiple-outline',
        '/scan': 'mdi-credit-card-scan',
        '/agent': 'mdi-robot-happy-outline',
        '/repo': 'mdi-github',
        '/term': 'mdi-console'
      }
      return routeIconMap[route] || 'mdi-file-document-outline'
    },
    // 提取路由对应的 i18n key（用于 tab 标题随语言切换）
    buildTabTitleKeyFromRoute(route) {
      try {
        return route?.meta?.titleKey || null
      } catch {
        return null
      }
    },
    // 根据当前路由动态生成标签标题
    buildTabTitleFromRoute(route) {
      try {
        const base = route.meta?.title || route.name || '页面'
        // 优先从 params 中提取有意义的尾段
        const getLast = (p) => {
          if (!p) return ''
          try {
            const s = decodeURIComponent(p)
            const segs = s.split(/[/\\]/).filter(Boolean)
            return segs[segs.length - 1] || s
          } catch {
            return p
          }
        }

        let extra = ''
        if (route.params && route.params.localPath) {
          extra = getLast(route.params.localPath)
        } else if (route.query && route.query.repoPath) {
          extra = getLast(route.query.repoPath)
        } else if (route.query && route.query.rootPath) {
          extra = getLast(route.query.rootPath)
        }

        // 针对常见页面优化标题
        if (route.name === 'finder' || route.name === 'ide' || route.name === 'space') {
          return extra ? `${base} · ${extra}` : base
        }
        if (route.name === 'moduleGraphs') {
          return extra ? `${base} · ${extra}` : base
        }
        return base
      } catch {
        return route.meta?.title || route.name || '页面'
      }
    },
    omitDesc(str, limit) {
      return omit(str, limit)
    },
    // 获取默认克隆路径显示文本
    getDefaultClonePathDisplay() {
      const key = window.electron.platform === 'win32' ? 'windows' : 'unix'
      return this.$t(`layout.dialogs.defaultClonePath.${key}`)
    },
    // 初始化默认标签页
    initializeDefaultTab() {
      // 如果没有打开的标签页，创建默认的首页标签
      if (this.openTabs.length === 0) {
        const currentPath = this.$route?.fullPath || this.$route?.path || '/start'
        const defaultTab = {
          id: ++this.tabIdCounter,
          title: '快速开始',
          titleKey: this.buildTabTitleKeyFromRoute(this.$route) || 'layout.menu.start',
          to: currentPath,
          icon: 'mdi-home',
          closable: true, // 默认标签页可关闭
          history: { stack: [currentPath], index: 0 }
        }
        this.openTabs.push(defaultTab)
        this.activeTabIndex = 0
      }
    },
    goBack() {
      // 保存当前操作到导航历史
      this.saveCurrentNavigationState('back')
      window.history.back()
    },
    goNext() {
      // 保存当前操作到导航历史
      this.saveCurrentNavigationState('forward')
      window.history.forward()
    },
    // 新增：跳转到配置页
    goToConfig() {
      // 二次确认
      const confirmed = confirm('确定要跳转到配置页吗？')
      if (!confirmed) return
      this.showConfigSnackbar = false
      this.$router.push('/model')
    },
    async checkOllama() {
      try {
        const { installed, running, pid } = await window.electron.checkOllamaIPC()
        this.ollamaInstalled = installed
        this.ollamaRunning = running
        this.ollamaPid = pid || null
        return installed && running
      } catch {
        this.ollamaInstalled = false
        this.ollamaRunning = false
        this.ollamaPid = null
        return false
      }
    },
    async checkPython() {
      try {
        const { success, version } = await window.electron.checkPythonIPC()

        if (!success) {
          this.pythonInstalled = false
          return false
        }

        // 使用正则表达式提取版本号
        const versionMatch = version.match(/^Python (\d+)\.(\d+)\.(\d+)$/)
        if (!versionMatch) {
          this.pythonInstalled = false
          return false
        }

        // 提取主版本号、次版本号、修订号
        const [, major, minor, patch] = versionMatch.map(Number)

        // 目标版本号
        const targetVersion = { major: 3, minor: 9, patch: 0 }

        // 比较版本号
        if (
          major > targetVersion.major ||
          (major === targetVersion.major && minor > targetVersion.minor) ||
          (major === targetVersion.major &&
            minor === targetVersion.minor &&
            patch >= targetVersion.patch)
        ) {
          return true // 如果当前版本大于目标版本
        }

        return false // 如果当前版本小于或等于目标版本
      } catch {
        this.pythonInstalled = false
        return false
      }
    },
    async checkPandoc() {
      try {
        const { installed } = await window.electron.checkPandocIPC()
        this.pandocInstalled = installed
        return installed
      } catch {
        this.pandocInstalled = false
        return false
      }
    },
    async checkGit() {
      try {
        const { installed } = await window.electron.checkGitIPC()
        this.gitInstalled = installed
        return installed
      } catch {
        this.gitInstalled = false
        return false
      }
    },
    changeFmHttpTip(state) {
      switch (state) {
        case '正在重启':
          this.fmHttpToggleTip = '正在重启'
          break
        case '已关闭':
          this.fmHttpToggleTip = '启动索引服务'
          break
        case '已启动':
          this.fmHttpToggleTip = '强制关闭索引服务'
          break
        default:
          this.fmHttpToggleTip = '操作索引服务'
      }
    },

    async toggleFmHttpService() {
      await this.handleFmService(this.fmHttpHealthState === '已启动' ? 'stop' : 'start')
    },
    async handleNav(item) {
      // 如果点击的是 IDE 路由
      if (item.to === '/ide') {
        // 二次确认
        const result = await confirm('是否确认打开 IDE？', '确认', {
          confirmButtonText: '确定',
          cancelButtonText: '取消',
          type: 'warning'
        })
        if (!result) return
        // IDE 路由不保存到导航历史；Main 只接受闭合 route ID。
        await window.electron.openNewWindowIDE('ide')
        return
      }

      // 保存当前导航项到历史记录（排除 standalone 路由）
      if (!item.standalone) {
        this.saveNavigationToHistory(item)
      }

      // 创建新标签页（允许重复路由）
      this.openTab(item)
    },

    // 路由守卫可能拒绝离开草稿。成功后、$route 监听器记录历史前再提交标签变更。
    async navigatePlanTab(tab, target, { historyIndex, closing, createTab } = {}) {
      const requestId = ++this.planNavigationId
      const currentPath = this.$route.fullPath
      let committed = false
      const finish = this.$router.afterEach((to, from, failure) => {
        if (requestId !== this.planNavigationId || this.layoutDisposed || committed) return
        // 仅当前路径重复导航可直接恢复同一标签，守卫拒绝或重定向都保留旧状态。
        if (to.fullPath !== target || (failure && currentPath !== target)) return
        if (this.$route.fullPath !== target) return
        if (closing) {
          const index = this.openTabs.indexOf(closing)
          if (index < 0) return
          this.openTabs.splice(index, 1)
          this.clearTabState(closing.id)
        }
        if (createTab) tab = createTab()
        if (tab) {
          let index = this.openTabs.findIndex((item) => item.id === tab.id)
          if (index < 0) index = this.openTabs.push(tab) - 1
          const selected = this.openTabs[index]
          if (historyIndex !== undefined) selected.history.index = historyIndex
          selected.to = target
          this.activeTabIndex = index
          this.lastNavigatedTabId = selected.id
          if (selected.id === 'paperclip' && this.projects.repos.some((repo) => repo.id === to.query.repoId)) {
            this.projects.selectedId = to.query.repoId
          }
        } else {
          this.activeTabIndex = 0
          this.lastNavigatedTabId = null
        }
        committed = true
        this.debouncedSaveTabSession()
      })
      try {
        await this.$router.push(target)
        return committed
      } catch (error) {
        console.warn('[Workspace] Plan navigation failed', error?.name)
        return false
      } finally {
        finish()
      }
    },

    // 打开新标签页（允许重复路由）
    openTab(item) {
      const isPaperclip = item.id === 'paperclip' || /^\/paperclip(?:\?|$)/.test(item.to)
      if (isPaperclip) {
        const existingIndex = this.openTabs.findIndex((tab) => tab.id === 'paperclip')
        if (existingIndex !== -1) {
          const tab = this.openTabs[existingIndex]
          if (item.to === '/paperclip') return this.switchToTab(tab)
          return this.navigatePlanTab(tab, item.to)
        }
      }

      const createTab = () => ({
        id: isPaperclip ? 'paperclip' : ++this.tabIdCounter,
        title: item.title,
        titleKey: item.titleKey || null,
        to: item.to,
        icon: item.icon,
        closable: true,
        history: { stack: [item.to], index: 0 }
      })

      if (isPaperclip || this.$route.path === '/paperclip') {
        return this.navigatePlanTab(null, item.to, { createTab }).then((opened) => {
          if (opened) this.onTabOperationComplete()
          return opened
        })
      }

      const newTab = createTab()
      this.isTabSwitching = true
      this.openTabs.push(newTab)
      this.activeTabIndex = this.openTabs.length - 1
      this.lastNavigatedTabId = newTab.id

      // 跳转到新页面（路由相同也可重复打开）
      this.$router
        .push(item.to)
        .then(() => {
          // 路由跳转完成后，等待页面渲染完成再隐藏loading
          this.$nextTick(() => {
            setTimeout(() => {
              this.isTabSwitching = false
              console.log('打开标签页 - 隐藏loading状态')
            }, 100)
          })
        })
        .catch((err) => {
          console.error('打开标签页路由跳转失败:', err)
          this.isTabSwitching = false
        })

      // 自动保存标签页会话
      this.debouncedSaveTabSession()

      // 触发剪切板监听恢复
      this.onTabOperationComplete()
    },

    // 切换到指定标签页
    switchToTab(tab) {
      if (!tab) return
      const target = tab.history?.stack?.[tab.history.index] || tab.to
      if (!tab.paperclipResourceKind && (tab.id === 'paperclip' || this.$route.path === '/paperclip')) {
        return this.navigatePlanTab(tab, target)
      }
      const index = this.openTabs.indexOf(tab)
      if (index >= 0) this.activeTabIndex = index
      console.log('[TabSwitch] 开始切换标签页:', tab.title)

      // 保存当前标签页的状态（如果有的话）
      const currentTab = this.openTabs[this.activeTabIndex]
      if (currentTab && currentTab.id !== tab.id) {
        // 这里可以保存当前页面的滚动位置、表单数据等状态
        // 具体的状态数据需要从各个页面组件中获取
        console.log(`[TabState] 准备保存当前标签页 ${currentTab.id} 的状态`)
      }

      this.lastNavigatedTabId = tab.id
      tab.to = target

      // activeTabIndex 改变后，viewCacheKey 会先变，
      // 在 router 真正切换前 KeepAlive 会用旧 Component 重挂一次，出现"假渲染旧内容"。
      // 仅当目标路径与当前不同时，启用 overlay 遮住过渡期。
      const currentPath = this.$route.fullPath || this.$route.path
      const needSwitch = target !== currentPath
      if (needSwitch) {
        this.isTabSwitching = true
      }

      this.$router
        .push(target)
        .then(() => {
          console.log('[TabSwitch] 标签页切换完成:', tab.title)

          // 恢复目标标签页的状态（如果有的话）
          const savedState = this.getTabState(tab.id)
          if (savedState) {
            console.log(`[TabState] 恢复标签页 ${tab.id} 的状态:`, savedState)
          }
        })
        .catch(() => {
          console.log('[TabSwitch] 标签页切换失败')
        })
        .finally(() => {
          if (needSwitch) {
            // 等 KeepAlive 切换新实例后再撤掉遮罩，避免抖动
            this.$nextTick(() => {
              this.isTabSwitching = false
            })
          }
        })

      // 自动保存标签页会话
      this.debouncedSaveTabSession()
    },

    // 当前标签返回
    goBackCurrentTab() {
      const tab = this.openTabs[this.activeTabIndex]
      if (!tab || !tab.history) return
      if (tab.history.index > 0) {
        if (tab.id === 'paperclip') {
          const historyIndex = tab.history.index - 1
          return this.navigatePlanTab(tab, tab.history.stack[historyIndex], { historyIndex })
        }
        tab.history.index -= 1
        const target = tab.history.stack[tab.history.index]
        tab.to = target
        this.lastNavigatedTabId = tab.id
        this.$router.push(target)

        // 自动保存标签页会话
        this.debouncedSaveTabSession()
      }
    },
    // 当前标签前进
    goForwardCurrentTab() {
      const tab = this.openTabs[this.activeTabIndex]
      if (!tab || !tab.history) return
      if (tab.history.index < tab.history.stack.length - 1) {
        if (tab.id === 'paperclip') {
          const historyIndex = tab.history.index + 1
          return this.navigatePlanTab(tab, tab.history.stack[historyIndex], { historyIndex })
        }
        tab.history.index += 1
        const target = tab.history.stack[tab.history.index]
        tab.to = target
        this.lastNavigatedTabId = tab.id
        this.$router.push(target)

        // 自动保存标签页会话
        this.debouncedSaveTabSession()
      }
    },

    // 关闭标签页
    closeTab(index) {
      // 获取要关闭的标签页ID，用于清除状态
      const tabToClose = this.openTabs[index]
      const tabId = tabToClose?.id
      const closingPaperclip = tabId === 'paperclip'

      if (closingPaperclip && index === this.activeTabIndex && this.$route.path === '/paperclip') {
        const next = this.openTabs[index + 1] || this.openTabs[index - 1]
        const target = next?.history?.stack?.[next.history.index] || next?.to || '/start'
        return this.navigatePlanTab(next, target, { closing: tabToClose }).then((closed) => {
          if (closed) this.onTabOperationComplete()
          return closed
        })
      }

      this.closePaperclipResourceSession(tabToClose)

      this.openTabs.splice(index, 1)

      // 清除关闭标签页的状态
      if (tabId) {
        this.clearTabState(tabId)
      }

      // 如果关闭的是当前激活的标签页
      if (index === this.activeTabIndex) {
        // 计算新的激活索引
        this.activeTabIndex = Math.min(index, this.openTabs.length - 1)
        // 切换到新的激活标签页（若仍存在）
        if (this.openTabs.length > 0 && this.openTabs[this.activeTabIndex]) {
          this.switchToTab(this.openTabs[this.activeTabIndex])
        } else if (closingPaperclip && this.$route.path === '/paperclip') {
          this.$router.replace('/start')
        }
      } else if (index < this.activeTabIndex) {
        // 如果关闭的标签页在当前激活标签页之前，调整索引
        this.activeTabIndex--
      }

      // 自动保存标签页会话
      this.debouncedSaveTabSession()

      // 触发剪切板监听恢复
      this.onTabOperationComplete()
    },

    // —— 标签拖拽排序 / 跨窗口转移 ——
    buildWorkspaceTabDescriptor(tab) {
      if (!tab) return null
      const sourceHistory = tab.history || { stack: [tab.to], index: 0 }
      let stack = Array.isArray(sourceHistory.stack) ? [...sourceHistory.stack] : [tab.to]
      let index = Number.isSafeInteger(sourceHistory.index) ? sourceHistory.index : stack.length - 1
      if (stack.length > 32) {
        const removed = stack.length - 32
        stack = stack.slice(removed)
        index -= removed
      }
      index = Math.max(0, Math.min(index, stack.length - 1))
      const route = stack[index] || tab.to
      if (!route) return null
      if (stack[index] !== route) stack[index] = route

      return {
        route,
        title: String(tab.title || this.getTabTitle(tab) || '页面').slice(0, 120),
        titleKey: tab.titleKey || null,
        titleSuffix: tab.titleSuffix || null,
        icon: tab.icon || null,
        closable: tab.closable !== false,
        history: { stack, index },
        sessionBound: Boolean(tab.paperclipResourceKind)
      }
    },
    readWorkspaceTransferId(event) {
      const dataTransfer = event?.dataTransfer
      if (!dataTransfer) return null
      const direct = dataTransfer.getData(WORKSPACE_TAB_MIME)
      if (direct) return direct
      const fallback = dataTransfer.getData('text/plain')
      return fallback.startsWith(WORKSPACE_TAB_TEXT_PREFIX)
        ? fallback.slice(WORKSPACE_TAB_TEXT_PREFIX.length)
        : null
    },
    hasWorkspaceTransferType(event) {
      const types = Array.from(event?.dataTransfer?.types || [])
      return types.includes(WORKSPACE_TAB_MIME)
    },
    onTabDragStart(index, event) {
      const tab = this.openTabs[index]
      if (!tab || tab.paperclipResourceKind || !window.githaveWorkspaceTabs) {
        event?.preventDefault?.()
        if (tab?.paperclipResourceKind) {
          this.$store?.dispatch('snackbar/showSnackbar', {
            message: '该标签绑定当前窗口的临时会话，不能拖到其他窗口',
            color: 'warning'
          })
        }
        return
      }

      const descriptor = this.buildWorkspaceTabDescriptor(tab)
      const begun = descriptor
        ? window.githaveWorkspaceTabs.beginTransfer(descriptor)
        : { ok: false }
      if (!begun?.ok || !begun.transferId) {
        console.warn('[workspace-tabs] begin transfer rejected', {
          error: begun?.error || 'INVALID_DESCRIPTOR',
          route: descriptor?.route || null
        })
        event?.preventDefault?.()
        this.$store?.dispatch('snackbar/showSnackbar', {
          message: '当前标签暂时不能拆分到新窗口',
          color: 'warning'
        })
        return
      }

      this.draggingTabIndex = index
      this.draggingTransferId = begun.transferId
      this.pendingTabTransfers.set(begun.transferId, tab.id)
      const expiresIn = Number.isFinite(begun.expiresAt)
        ? Math.max(0, begun.expiresAt - Date.now())
        : 30_000
      window.setTimeout(() => {
        if (this.pendingTabTransfers.get(begun.transferId) === tab.id) {
          this.pendingTabTransfers.delete(begun.transferId)
        }
      }, expiresIn + 250)
      this.lastTabDragPoint = { x: event.screenX, y: event.screenY }
      this.tabDragWasOutsideToolbar = false
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData(WORKSPACE_TAB_MIME, begun.transferId)
      event.dataTransfer.setData(
        'text/plain',
        `${WORKSPACE_TAB_TEXT_PREFIX}${begun.transferId}`
      )
    },
    onTabDrag(event) {
      if (!this.draggingTransferId) return
      if (Number.isFinite(event.screenX) && Number.isFinite(event.screenY)) {
        if (event.screenX !== 0 || event.screenY !== 0) {
          this.lastTabDragPoint = { x: event.screenX, y: event.screenY }
          const insideToolbar =
            event.screenX >= window.screenX &&
            event.screenX <= window.screenX + window.outerWidth &&
            event.screenY >= window.screenY &&
            event.screenY <= window.screenY + 56
          if (!insideToolbar) this.tabDragWasOutsideToolbar = true
        }
      }
    },
    async onTabDragEnd(event) {
      const transferId = this.draggingTransferId
      const point = this.lastTabDragPoint
      const dropEffect = event?.dataTransfer?.dropEffect || 'none'
      const shouldDetach =
        Boolean(transferId) &&
        dropEffect === 'none' &&
        this.tabDragWasOutsideToolbar &&
        point &&
        Number.isFinite(point.x) &&
        Number.isFinite(point.y)

      this.draggingTabIndex = null
      this.draggingTransferId = null
      this.lastTabDragPoint = null
      this.tabDragWasOutsideToolbar = false
      if (!transferId) return

      if (shouldDetach) {
        const detached = await window.githaveWorkspaceTabs.detachTransfer(
          transferId,
          point.x,
          point.y
        )
        if (detached?.ok || detached?.error === 'TRANSFER_ALREADY_CLAIMED') return
      } else if (dropEffect === 'move') {
        // 目标窗口已接住拖拽；等待 Main 的 completed receipt 后再删除源标签。
        return
      }

      await window.githaveWorkspaceTabs.cancelTransfer(transferId).catch(() => undefined)
      this.pendingTabTransfers.delete(transferId)
    },
    onWorkspaceTabTransferCompleted(receipt) {
      const transferId = receipt?.transferId
      const tabId = this.pendingTabTransfers.get(transferId)
      if (tabId === undefined) return
      this.pendingTabTransfers.delete(transferId)

      const index = this.openTabs.findIndex((tab) => tab.id === tabId)
      if (index === -1) return
      const wasActive = index === this.activeTabIndex
      this.openTabs.splice(index, 1)
      this.clearTabState(tabId)

      if (this.openTabs.length === 0) {
        this.activeTabIndex = 0
        this.openTab(this.addableTabItems[0])
      } else if (wasActive) {
        this.activeTabIndex = Math.min(index, this.openTabs.length - 1)
        this.switchToTab(this.openTabs[this.activeTabIndex])
      } else if (index < this.activeTabIndex) {
        this.activeTabIndex -= 1
      }
      this.debouncedSaveTabSession()
    },
    onTabDragOver(event) {
      if (
        !this.draggingTransferId &&
        !this.hasWorkspaceTransferType(event) &&
        !this.readWorkspaceTransferId(event)
      ) {
        return
      }
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    },
    onTabsDragOver(event) {
      this.onTabDragOver(event)
    },
    async onTabsContainerDrop(event) {
      event.preventDefault()
      await this.onTabDrop(this.openTabs.length, event)
    },
    async onTabDrop(targetIndex, event) {
      const from = this.draggingTabIndex
      const transferId = this.readWorkspaceTransferId(event)

      if (from !== null && from !== undefined) {
        event?.preventDefault?.()
        const activeId = this.openTabs[this.activeTabIndex]?.id
        const moved = this.openTabs.splice(from, 1)[0]
        const insertAt = from < targetIndex ? targetIndex - 1 : targetIndex
        this.openTabs.splice(Math.max(0, insertAt), 0, moved)
        const newActiveIndex = this.openTabs.findIndex((tab) => tab.id === activeId)
        if (newActiveIndex !== -1) this.activeTabIndex = newActiveIndex

        this.draggingTabIndex = null
        this.draggingTransferId = null
        if (transferId) {
          this.pendingTabTransfers.delete(transferId)
          await window.githaveWorkspaceTabs.cancelTransfer(transferId).catch(() => undefined)
        }
        this.debouncedSaveTabSession()
        return
      }

      if (!transferId) return
      event?.preventDefault?.()
      await this.receiveWorkspaceTabTransfer(transferId, targetIndex)
    },
    async receiveWorkspaceTabTransfer(transferId, targetIndex = this.openTabs.length) {
      const workspaceTabs = window.githaveWorkspaceTabs
      if (!workspaceTabs) return false
      const claimed = await workspaceTabs.claimTransfer(transferId)
      if (!claimed?.ok || !claimed.descriptor) return false

      const descriptor = claimed.descriptor
      const existingPaperclipIndex =
        descriptor.route === '/paperclip'
          ? this.openTabs.findIndex((tab) => tab.id === 'paperclip')
          : -1
      if (existingPaperclipIndex !== -1) {
        this.activeTabIndex = existingPaperclipIndex
        this.switchToTab(this.openTabs[existingPaperclipIndex])
        const acknowledged = await workspaceTabs.acknowledgeTransfer(transferId)
        return acknowledged?.ok === true
      }

      const isPaperclip = descriptor.route === '/paperclip'
      const newTab = {
        id: isPaperclip ? 'paperclip' : ++this.tabIdCounter,
        title: descriptor.title,
        titleKey: descriptor.titleKey,
        titleSuffix: descriptor.titleSuffix,
        to: descriptor.route,
        icon: descriptor.icon,
        closable: descriptor.closable,
        history: descriptor.history,
        hasCustomTitle: Boolean(descriptor.titleSuffix)
      }
      const insertAt = Math.max(0, Math.min(targetIndex, this.openTabs.length))
      this.openTabs.splice(insertAt, 0, newTab)
      this.activeTabIndex = insertAt
      this.lastNavigatedTabId = newTab.id

      try {
        await this.$router.push(descriptor.route)
        const acknowledged = await workspaceTabs.acknowledgeTransfer(transferId)
        if (!acknowledged?.ok) throw new Error('transfer acknowledgement failed')
        this.debouncedSaveTabSession()
        return true
      } catch (error) {
        const insertedIndex = this.openTabs.findIndex((tab) => tab.id === newTab.id)
        if (insertedIndex !== -1) this.openTabs.splice(insertedIndex, 1)
        console.warn('[WorkspaceTabs] 接收标签失败:', error)
        return false
      }
    },
    async toggleCompactMode() {
      this.isCompactMode = !this.isCompactMode
      localStorage.setItem('isCompactMode', this.isCompactMode)
    },
    changeTip(state) {
      switch (state) {
        case '正在重启':
          this.toggleAppTip = '正在重启'
          break
        case '正在清理端口并重启核心服务':
        case '已关闭':
          this.toggleAppTip = '启动核心服务'
          break
        case '已启动':
          this.toggleAppTip = '强制关闭核心服务'
          break
        default:
          this.toggleAppTip = '操作核心服务'
      }
    },

    reloadPage() {
      location.reload()
    },
    async toggleAppService() {
      await this.handleAppService(this.appHealthState === '已启动' ? 'stop' : 'start')
    },
    // 手动切换主题功能已禁用
    // toggleTheme() {
    //   this.$vuetify.theme.global.name = this.isDark ? 'dark' : 'light'
    //   localStorage.setItem('isDark', this.isDark)
    // },

    detectSystemTheme() {
      // 始终跟随系统主题，不再使用localStorage保存的设置
      const isDarkMode = window.matchMedia('(prefers-color-scheme: dark)').matches
      this.isDark = isDarkMode
      this.$vuetify.theme.global.name = this.isDark ? 'dark' : 'light'
      // 移除localStorage中的主题设置，确保始终跟随系统
      localStorage.removeItem('isDark')
    },
    updateGroupState(item, state) {
      console.log('更新组状态：', item, state)
      item.expanded = state
    },
    saveNavState: _.debounce(function () {
      const navState = this.navItems
        .filter((item) => item.children)
        .reduce((acc, item) => {
          acc[item.titleKey || item.title] = item.expanded
          return acc
        }, {})
      localStorage.setItem('navState', JSON.stringify(navState))
    }, 300),
    getNavTitle(item) {
      if (this.paper && item?.to === '/start') return this.$t('quickStart.workspace.title')
      if (item?.id === 'paperclip') return this.$t('quickStart.workspace.agent')
      if (!item) return ''
      if (item.titleKey) {
        try {
          return this.$t(item.titleKey)
        } catch {
          // 字典缺失则回退
        }
      }
      return item.title || ''
    },
    getTabTitle(tab) {
      if (this.paper && tab?.to === '/start') return this.$t('quickStart.workspace.title')
      if (tab?.id === 'paperclip') return this.$t('quickStart.workspace.agent')
      if (!tab) return ''
      if (tab.titleKey) {
        try {
          const translated = this.$t(tab.titleKey)
          return tab.titleSuffix ? `${translated}${tab.titleSuffix}` : translated
        } catch {
          // 字典缺失则回退
        }
      }
      return tab.title || ''
    },
    async handleAppService(action) {
      return this.changeService('core', action)
    },
    async handleFmService(action) {
      return this.changeService('fm', action)
    },
    async changeService(type, action) {
      const isCore = type === 'core'
      const busy = isCore ? 'isTogglingApp' : 'isTogglingFm'
      if (this[busy] || this.isRestarting) return
      this[busy] = true
      this.serviceActionError = ''
      try {
        if (action === 'start') this.serviceLogs = []
        const result = action === 'start'
          ? isCore
            ? await window.electron.startApp((await window.electron.sysConfig()).configPath)
            : await window.electron.startFmHttp((await window.electron.fmConfig()).configPath)
          : isCore
            ? await window.electron.stopApp()
            : await window.electron.stopFmHttp()
        if (!(action === 'start' ? result?.started : result?.stopped) || result.ok === false) {
          this.serviceActionError = result?.error || this.$t('quickStart.workspace.serviceError')
          return
        }
        await this.checkAllServicesStatus()
        this[isCore ? 'coreDialog' : 'fmDialog'] = false
      } catch (error) {
        console.warn('[Workspace] Service operation failed', error?.name)
        this.serviceActionError = this.$t('quickStart.workspace.serviceError')
      } finally {
        this[busy] = false
      }
    },

    // 获取重启对话框标题
    getRestartTitle() {
      const map = { core: 'core', fm: 'fm', both: 'both' }
      return this.$t(`layout.dialogs.restart.${map[this.restartType] || 'default'}`)
    },

    // 获取重启对话框描述
    getRestartDescription() {
      const map = { core: 'descCore', fm: 'descFm', both: 'descBoth' }
      return this.$t(`layout.dialogs.restart.${map[this.restartType] || 'descDefault'}`)
    },

    // 处理重启服务
    async handleRestartService(type) {
      if (this.isRestarting || this.isTogglingApp || this.isTogglingFm) return

      // 二次确认
      if (type === 'both') {
        const confirmed = confirm('您确定要重启所有服务吗？', '确认重启', {
          confirmButtonText: '重启',
          cancelButtonText: '取消'
        })
        if (!confirmed) return
      }

      this.restartType = type
      this.isRestarting = true
      this.showRestartDialog = true

      // 重置进度状态
      this.restartProgress.forEach((step) => {
        step.status = 'pending'
      })

      try {
        // 步骤1: 停止服务
        this.restartProgress[0].status = 'running'
        this.restartProgress[0].text =
          type === 'core' ? '停止核心服务' : type === 'fm' ? '停止索引服务' : '停止所有服务'

        if (type === 'core' || type === 'both') {
          const result = await window.electron.stopApp()
          if (!result?.stopped) throw new Error(result?.error || '停止核心服务失败')
        }

        if (type === 'fm' || type === 'both') {
          const result = await window.electron.stopFmHttp()
          if (!result?.stopped) throw new Error(result?.error || '停止索引服务失败')
        }

        this.restartProgress[0].status = 'completed'
        await new Promise((resolve) => setTimeout(resolve, 500))

        // 步骤2: 冷却等待
        this.restartProgress[1].status = 'running'
        this.restartProgress[1].text = '冷却等待 (3 秒)'
        await new Promise((resolve) => setTimeout(resolve, 3000))
        this.restartProgress[1].status = 'completed'
        await new Promise((resolve) => setTimeout(resolve, 500))

        // 步骤3: 启动服务
        this.restartProgress[2].status = 'running'
        this.restartProgress[2].text =
          type === 'core' ? '启动核心服务' : type === 'fm' ? '启动索引服务' : '启动所有服务'

        // 启动服务日志监听
        // await this.startServiceLogListening()

        if (type === 'core' || type === 'both') {
          const sysConfigResp = await window.electron.sysConfig()
          const startAppResult = await window.electron.startApp(sysConfigResp.configPath)
          if (!startAppResult.started) {
            throw new Error('启动核心服务失败')
          }
        }

        if (type === 'fm' || type === 'both') {
          const fmConfigResp = await window.electron.fmConfig()
          const startFmResult = await window.electron.startFmHttp(fmConfigResp.configPath)
          if (!startFmResult.started) {
            throw new Error('启动索引服务失败')
          }
        }

        this.restartProgress[2].status = 'completed'
        await new Promise((resolve) => setTimeout(resolve, 1000))

        // 步骤4: 状态检测
        this.restartProgress[3].status = 'running'
        this.restartProgress[3].text = '检测服务状态'

        await this.checkAllServicesStatus()
        if ((type !== 'fm' && this.appHealthState !== '已启动') ||
            (type !== 'core' && this.fmHttpHealthState !== '已启动')) {
          throw new Error(this.appHealthError || this.fmHealthError || this.$t('quickStart.workspace.serviceError'))
        }

        this.restartProgress[3].status = 'completed'
        await new Promise((resolve) => setTimeout(resolve, 500))

        // 步骤5: 完成
        this.restartProgress[4].status = 'running'
        this.restartProgress[4].text = '重启完成'
        await new Promise((resolve) => setTimeout(resolve, 1000))
        this.restartProgress[4].status = 'completed'

        // 显示成功消息
        this.$store.dispatch('snackbar/showSnackbar', {
          message: `${this.getServiceName(type)}重启完成`,
          color: 'success'
        })
      } catch (error) {
        console.error('重启服务失败:', error)

        // 标记当前步骤为失败
        const currentStepIndex = this.restartProgress.findIndex((step) => step.status === 'running')
        if (currentStepIndex !== -1) {
          this.restartProgress[currentStepIndex].status = 'error'
        }

        this.$store.dispatch('snackbar/showSnackbar', {
          message: `${this.getServiceName(type)}重启失败，请检查服务状态`,
          color: 'error'
        })
      } finally {
        this.isRestarting = false
        // 关闭相关对话框
        this.coreDialog = false
        this.fmDialog = false

        // v2: 不再自动 stop —— 保持三路监听常驻，由 LogConsole 上的"监听中"chip 显式控制

        // 3秒后关闭进度对话框
        setTimeout(() => {
          this.showRestartDialog = false
        }, 3000)
      }
    },

    // 获取服务名称
    getServiceName(type) {
      switch (type) {
        case 'core':
          return '核心服务'
        case 'fm':
          return '索引服务'
        case 'both':
          return '所有服务'
        default:
          return '服务'
      }
    },

    // Tabs 翻页按钮：触发 v-tabs 内部左右滑动
    pageTabs(direction) {
      const host = this.$refs.tabsRef && this.$refs.tabsRef.$el
      if (!host) return
      const selector = direction === 'prev' ? '.v-slide-group__prev' : '.v-slide-group__next'
      const btn = host.querySelector(selector)
      if (!btn) return
      for (let i = 0; i < 3; i++) btn.click()
      setTimeout(() => this.updateTabsScrollState(), 150)
    },

    updateTabsScrollState() {
      try {
        const host = this.$refs.tabsRef && this.$refs.tabsRef.$el
        if (!host) return
        const prevBtn = host.querySelector('.v-slide-group__prev')
        const nextBtn = host.querySelector('.v-slide-group__next')
        this.tabsCanScrollPrev = prevBtn ? !prevBtn.hasAttribute('disabled') : false
        this.tabsCanScrollNext = nextBtn ? !nextBtn.hasAttribute('disabled') : false
      } catch {
        this.tabsCanScrollPrev = false
        this.tabsCanScrollNext = false
      }
    },

    // 切换日志控制台显示
    toggleLogConsole() {
      this.showLogConsole = !this.showLogConsole

      // 如果打开控制台，确保日志监听已启动
      if (this.showLogConsole && !this.serviceLogListening) {
        this.startServiceLogListening()
      }
    },

    // 切换服务日志监听状态
    async toggleServiceLogListening() {
      if (this.serviceLogListening) {
        await this.stopServiceLogListening()
      } else {
        await this.startServiceLogListening()
      }
    },

    // 清空服务日志
    clearServiceLogs() {
      this.serviceLogs = []
    },

    // 保存导航项到历史记录
    saveNavigationToHistory(item) {
      try {
        // 检查是否应该保存此导航项
        if (!this.shouldSaveNavigation(item)) {
          return
        }

        const navigationData = {
          title: item.title,
          to: item.to,
          icon: item.icon,
          timestamp: Date.now(),
          type: 'navigation',
          standalone: item.standalone || false
        }

        // 更新导航历史数组
        this.navigationHistory.push(navigationData)

        // 限制历史记录数量，保留最近50条
        if (this.navigationHistory.length > 50) {
          this.navigationHistory = this.navigationHistory.slice(-50)
        }

        this.currentHistoryIndex = this.navigationHistory.length - 1

        // 保存到localStorage
        localStorage.setItem(
          'githave-navigation-history',
          JSON.stringify({
            history: this.navigationHistory,
            currentIndex: this.currentHistoryIndex,
            lastNavigation: navigationData
          })
        )
      } catch (error) {
        console.warn('保存导航历史失败:', error)
      }
    },

    // 判断是否应该保存导航项
    shouldSaveNavigation(item) {
      // 不保存 standalone 路由
      if (item.standalone) {
        return false
      }

      // 不保存特定路由
      const excludeRoutes = ['/ide', '/onboarding']
      if (excludeRoutes.includes(item.to)) {
        return false
      }

      return true
    },

    // 保存当前导航状态（用于返回上一步/下一步）
    saveCurrentNavigationState(action) {
      try {
        const currentRoute = this.$route
        const navigationData = {
          title: currentRoute.meta?.title || '未知页面',
          to: currentRoute.path,
          timestamp: Date.now(),
          type: action // 'back' 或 'forward'
        }

        // 更新导航历史数组
        this.navigationHistory.push(navigationData)

        // 限制历史记录数量
        if (this.navigationHistory.length > 50) {
          this.navigationHistory = this.navigationHistory.slice(-50)
        }

        this.currentHistoryIndex = this.navigationHistory.length - 1

        // 保存到localStorage
        localStorage.setItem(
          'githave-navigation-history',
          JSON.stringify({
            history: this.navigationHistory,
            currentIndex: this.currentHistoryIndex,
            lastNavigation: navigationData
          })
        )
      } catch (error) {
        console.warn('保存导航状态失败:', error)
      }
    },

    // 从localStorage加载导航历史
    loadNavigationHistory() {
      try {
        const savedData = localStorage.getItem('githave-navigation-history')
        if (savedData) {
          const data = JSON.parse(savedData)
          this.navigationHistory = data.history || []
          this.currentHistoryIndex = data.currentIndex || -1
          return data.lastNavigation
        }
      } catch (error) {
        console.warn('加载导航历史失败:', error)
      }
      return null
    },

    // 根据保存的导航历史初始化页面
    initializeFromSavedNavigation() {
      console.log('初始化导航历史', this.$route)
      const lastNavigation = this.loadNavigationHistory()

      // 检查是否应该恢复导航历史
      const shouldRestore = this.shouldRestoreNavigation(lastNavigation)

      if (shouldRestore && lastNavigation && lastNavigation.to && this.$route.path === '/') {
        console.log('从保存的导航历史恢复到:', lastNavigation)
        this.$router.push(lastNavigation.to).catch((err) => {
          console.warn('恢复导航失败:', err)
        })
      }
    },

    // 判断是否应该恢复导航历史
    shouldRestoreNavigation(lastNavigation) {
      if (!lastNavigation || !lastNavigation.to) {
        return false
      }

      // 排除 standalone 路由（如 IDE、onboarding 等）
      const standaloneRoutes = ['/ide', '/onboarding']
      if (standaloneRoutes.includes(lastNavigation.to)) {
        return false
      }

      // 检查路由配置中的 standalone 属性
      const route = this.$router.getRoutes().find((r) => r.path === lastNavigation.to)
      if (route && route.meta && route.meta.standalone) {
        return false
      }

      // 检查当前窗口是否是新打开的 IDE 窗口
      // 通过检查 URL hash 或其他标识来判断
      if (window.location.hash.includes('/ide')) {
        return false
      }

      return true
    },

    // 检查所有服务状态
    async checkAllServicesStatus() {
      const [app, index] = await Promise.allSettled([
        window.electron.checkAppHealth(),
        window.electron.checkFmHttpHealth()
      ])
      if (this.layoutDisposed) return
      const core = serviceHealth(app.value)
      const fm = serviceHealth(index.value)
      this.appHealthState = core.state
      this.fmHttpHealthState = fm.state
      this.appHealthError = core.error || (app.status === 'rejected' ? this.$t('quickStart.workspace.serviceError') : '')
      this.fmHealthError = fm.error || (index.status === 'rejected' ? this.$t('quickStart.workspace.serviceError') : '')
      this.changeTip(core.state)
      this.changeFmHttpTip(fm.state)
      this.servicesReady = core.ready && fm.ready

      // —— 本地环境依赖检查 ——
      const python = await this.checkPython()
      const pandoc = await this.checkPandoc()
      const git = await this.checkGit()
      this.healthState = python && pandoc && git ? 'yes' : 'no'

      // NOTE: 历史版本会在 servicesReady=true 时调 stopServiceLogListener() 释放监听，
      // 导致用户后续打开控制台时 service-log/winston-log/child-process-log 全部断流。
      // v2 后改成全程保持监听（FIFO buffer 已限 maxServiceLogEntries=6000，不会内存泄漏），
      // 关闭逻辑改由用户在控制台 chip 上手动 stop。
    },

    // 设置服务日志监听器：三路并联（service-log / winston-log / child-process-log）
    setupServiceLogListener() {
      // 清理之前注册过的（防止多次 setup 累积）
      this._cleanupAllLogListeners()
      if (!window.electron) return

      if (window.electron.onServiceLog) {
        this.serviceLogListener = window.electron.onServiceLog((logData) => {
          this.addServiceLogEntry(logData)
        })
      }
      if (window.electron.onWinstonLog) {
        this.winstonLogListener = window.electron.onWinstonLog((logData) => {
          this.addServiceLogEntry(logData)
        })
      }
      if (window.electron.onChildProcessLog) {
        this.childProcessLogListener = window.electron.onChildProcessLog((logData) => {
          this.addServiceLogEntry(logData)
        })
      }
    },

    _cleanupAllLogListeners() {
      if (this.serviceLogListener) {
        try {
          this.serviceLogListener()
        } catch {
          /* ignore */
        }
        this.serviceLogListener = null
      }
      if (this.winstonLogListener) {
        try {
          this.winstonLogListener()
        } catch {
          /* ignore */
        }
        this.winstonLogListener = null
      }
      if (this.childProcessLogListener) {
        try {
          this.childProcessLogListener()
        } catch {
          /* ignore */
        }
        this.childProcessLogListener = null
      }
    },

    // 兼容保留：旧调用点（beforeDestroy/restart 等）调的是 stopServiceLogListener
    async stopServiceLogListener() {
      try {
        this._cleanupAllLogListeners()
        if (window.electron?.stopServiceLog) await window.electron.stopServiceLog()
        if (window.electron?.stopWinstonLog) await window.electron.stopWinstonLog()
        if (window.electron?.stopChildProcessLog) await window.electron.stopChildProcessLog()
        console.log('服务日志监听已停止')
      } catch (error) {
        console.error('停止服务日志监听失败:', error)
      }
    },

    // 格式化日志时间
    formatLogTime(timestamp) {
      const date = new Date(timestamp)
      return date.toLocaleTimeString('zh-CN', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      })
    },

    // 添加服务日志条目
    // 兼容三个通道的字段差异：service-log/winston-log/child-process-log 都用 serviceName 表达服务来源
    addServiceLogEntry(logData) {
      const safe = logData && typeof logData === 'object' ? logData : {}
      // 服务来源：优先 logData.service（旧字段）→ serviceName（主进程现在统一字段）→ 'system'
      const rawService = safe.service || safe.serviceName || 'system'
      // 主进程 normalizeServiceTag 已经做过映射；前端这里只做兜底
      const service = this._mapServiceName(rawService)
      const time = safe.timestamp ? new Date(safe.timestamp).getTime() : Date.now()
      const logEntry = {
        id: `${time}-${Math.random().toString(36).slice(2, 9)}`,
        timestamp: time,
        time, // LogConsole.normalizeLog 期望的字段
        level: safe.level || safe.type || 'info',
        type: safe.type || safe.level || 'info',
        message: safe.message || '',
        service,
        source: service,
        detail: safe.detail || safe.stack || null
      }

      this.serviceLogs.push(logEntry)

      // 限制日志条目数量（FIFO）
      if (this.serviceLogs.length > this.maxServiceLogEntries) {
        this.serviceLogs = this.serviceLogs.slice(-this.maxServiceLogEntries)
      }
    },

    _mapServiceName(raw) {
      if (!raw) return 'electron'
      const t = String(raw).toLowerCase()
      if (t.startsWith('fm')) return 'fm' // fm / fm_http
      if (t.startsWith('bot')) return 'botgo' // bot / botgo
      if (t === 'app' || t === 'electron-core') return 'electron'
      if (t === 'system') return 'electron' // 兼容历史 winston serviceName='system'
      return t
    },

    // spec-004 T10：超 maxServiceLogEntries 时由子组件触发 FIFO drop
    removeOldestServiceLog() {
      if (this.serviceLogs.length > 0) {
        this.serviceLogs.shift()
      }
    },

    // 启动服务日志监听：三个通道并联开启
    //   service-log       → spawnAndTrack 转发的子进程 stdio（fm / botgo / app）
    //   winston-log       → electron 主进程 winston logger
    //   child-process-log → 子进程的细粒度 stdio（覆盖 service-log 之外的进程）
    async startServiceLogListening() {
      try {
        this.serviceLogListening = true
        this.showServiceLogs = true

        // NOTE: 不再每次 start 都清空 serviceLogs。
        // 用户场景：服务启动时日志早就推过来了，clear 反而让控制台一打开就是空的（用户报告的核心 bug）。
        // 真正想清空请走"清空"按钮 → clearServiceLogs。

        if (window.electron?.startServiceLog) await window.electron.startServiceLog()
        if (window.electron?.startWinstonLog) await window.electron.startWinstonLog()
        if (window.electron?.startChildProcessLog) await window.electron.startChildProcessLog()

        if (!this.layoutDisposed) this.setupServiceLogListener()

        console.log('服务日志监听已启动（service-log / winston-log / child-process-log）')
      } catch (error) {
        console.error('启动服务日志监听失败:', error)
        this.serviceLogListening = false
      }
    },

    // 停止服务日志监听：三个通道一起停
    async stopServiceLogListening() {
      try {
        this.serviceLogListening = false

        this._cleanupAllLogListeners()
        if (window.electron?.stopServiceLog) await window.electron.stopServiceLog()
        if (window.electron?.stopWinstonLog) await window.electron.stopWinstonLog()
        if (window.electron?.stopChildProcessLog) await window.electron.stopChildProcessLog()

        console.log('服务日志监听已停止')
      } catch (error) {
        console.error('停止服务日志监听失败:', error)
      }
    },

    // 重置操作UI状态
    resetOperationUI() {
      console.log('🔄 [DEBUG] resetOperationUI 开始执行')

      // 关闭所有相关对话框
      this.importDialog = false
      this.cloneDialog = false
      this.repoSelectionDialog = false
      this.duplicateCloneDialog = false
      this.operationProgress = false
      this.showRestartDialog = false

      // 清空一次性状态
      this.operationData = null
      this.selectedRepo = null
      this.duplicateRepos = []
      this.progressText = '正在处理...'
      this.progressValue = 0
      this.cloneMode = 'quick'
      this.customClonePath = ''

      // 网络监控确保停掉
      this.stopNetworkMonitoring?.().catch(() => {})

      // bump 一个 key，强制下次对话框重挂载
      this.dialogNonce++

      console.log('🔄 [DEBUG] resetOperationUI 执行完成')
    },

    // 处理协议回调
    async handleProtocolCallback(data) {
      if (data.route === 'auth-success' || data.route === 'auth') {
        await this.handleAuthCallback(data)
        return
      }
      if (this.__busyConfirmClone || this.__busyConfirmImport || this.operationData || this.openingTransfer) {
        this.$store?.dispatch('snackbar/showSnackbar', {
          message: this.$t('layout.dialogs.import.busy'), color: 'warning'
        })
        return
      }
      if (data.route === 'invalid-transfer') {
        this.$store?.dispatch('snackbar/showSnackbar', {
          message: '链接无效，请从 GitHave 仓库页重新打开。',
          color: 'error'
        })
        return
      }
      console.log('🚀 [DEBUG] 当前组件状态:', {
        importDialog: this.importDialog,
        cloneDialog: this.cloneDialog,
        operationProgress: this.operationProgress,
        dialogNonce: this.dialogNonce
      })

      try {
        this.openingTransfer = true
        // 关键：先把上一次可能残留的 UI/状态全部复位
        this.resetOperationUI()
        await this.$nextTick()
        console.log('🚀 [DEBUG] UI状态重置完成，开始处理具体操作')

        switch (data.route) {
          case 'import':
            console.log('🚀 [DEBUG] 处理导入操作')
            await this.handleImportOperation(data)
            break
          case 'clone':
            console.log('🚀 [DEBUG] 处理克隆操作')
            await this.handleCloneOperation(data)
            break
          default:
            console.log('🚀 [DEBUG] 未知的协议操作:', data.route)
        }
      } catch (error) {
        console.error('🚀 [DEBUG] 处理协议回调失败:', error)
        this.resetOperationUI()
        this.$store?.dispatch('snackbar/showSnackbar', {
          message: `操作失败: ${error.message}`,
          color: 'error'
        })
      } finally {
        this.openingTransfer = false
      }
    },

    // 处理导入索引操作
    async handleImportOperation(data) {
      console.log('📥 [DEBUG] handleImportOperation 开始执行')
      const { github, download, filename } = data

      if (!github || !download || !filename) {

        throw new Error('导入参数不完整')
      }

      console.log('📥 [DEBUG] 设置操作数据前状态:', {
        importDialog: this.importDialog
      })

      // 只负责赋值 + 打开
      this.operationData = data
      this.importDialog = true

      console.log('📥 [DEBUG] 设置操作数据后状态:', {
        importDialog: this.importDialog
      })
      console.log('📥 [DEBUG] handleImportOperation 执行完成')
    },

    // 确认导入操作
    async confirmImportOperation() {
      console.log('✅ [DEBUG] confirmImportOperation 被调用')
      console.log('✅ [DEBUG] 当前状态:', {
        busyFlag: this.__busyConfirmImport,
        importDialog: this.importDialog
      })

      if (this.__busyConfirmImport) {
        console.log('✅ [DEBUG] 操作正在进行中，跳过')
        return
      }
      this.__busyConfirmImport = true

      try {
        console.log('✅ [DEBUG] 开始确认导入操作')
        this.importDialog = false
        this.operationProgress = true
        this.progressText = '正在检查仓库状态...'
        this.progressValue = 10
        console.log('✅ [DEBUG] 弹窗状态更新完成')

        const { github, download, filename, owner, repo, branch } = this.operationData

        // 1. 检查仓库是否已存在
        const { listRepos } = await import('../service/api')
        const reposResponse = await listRepos()
        let existingRepo = null

        if (reposResponse.status === 200) {
          // 按repo.id降序排序，选择最新的仓库
          const matchingRepos = reposResponse.data.filter((r) => r.repo_url === github)
          if (branch && matchingRepos.length && !matchingRepos.some(r => !r.branch || r.branch === branch)) {
            throw new Error(this.$t('layout.dialogs.import.mismatch', { branch }))
          }
          const candidates = matchingRepos.filter(r => !branch || !r.branch || r.branch === branch)
          if (candidates.length > 1) {
            // 多个仓库，让用户选择
            this.operationProgress = false
            this.duplicateRepos = candidates.sort((a, b) => b.id - a.id)
            this.selectedRepo = this.duplicateRepos[0] // 默认选择最新的
            this.repoSelectionDialog = true
            return // 等待用户选择
          } else if (candidates.length === 1) {
            existingRepo = candidates[0]
          }
        }

        this.progressValue = 20

        // 2. 如果仓库不存在，先克隆仓库
        if (!existingRepo) {
          console.log('仓库不存在，开始克隆...')
          this.progressText = '仓库不存在，正在克隆仓库...'
          this.progressValue = 30

          const repoName = repo || github.split('/').pop().replace('.git', '')
          const ownerName = owner || github.split('/').slice(-2, -1)[0]

          // 执行克隆操作
          await this.executeCloneOperation({
            github,
            owner: ownerName,
            repo: repoName,
            branch: branch || 'main',
            description: `通过索引导入自动克隆的仓库: ${ownerName}/${repoName}${existingRepo?.description ? `。${existingRepo.description}` : ''}`,
            isPrivate: false
          })

          this.progressValue = 50

          // 重新获取仓库列表
          const updatedReposResponse = await listRepos()
          if (updatedReposResponse.status === 200) {
            // 按repo.id降序排序，选择最新的仓库
            const matchingRepos = updatedReposResponse.data.filter((r) => r.repo_url === github && (!branch || !r.branch || r.branch === branch))
            if (matchingRepos.length > 0) {
              existingRepo = matchingRepos.sort((a, b) => b.id - a.id)[0]
            }
          }

          if (!existingRepo) {
            throw new Error('仓库克隆失败，无法继续导入索引')
          }
        }


        // 3. 执行下载和解压操作
        await this.downloadAndExtractIndex(existingRepo, download, filename)
      } catch (error) {
        console.error('导入索引失败:', error)
        this.resetOperationUI()
        this.$store?.dispatch('snackbar/showSnackbar', {
          message: `导入索引失败: ${error.message}`,
          color: 'error'
        })
      } finally {
        this.__busyConfirmImport = false
      }
    },

    // 取消导入操作
    cancelImportOperation() {
      this.importDialog = false
      this.operationData = null
    },

    // 处理克隆仓库操作
    async handleCloneOperation(data) {
      console.log('📦 [DEBUG] handleCloneOperation 开始执行')
      const { github, owner, repo } = data

      if (!github || !owner || !repo) {

        throw new Error('克隆参数不完整')
      }

      console.log('📦 [DEBUG] 设置操作数据前状态:', {
        cloneDialog: this.cloneDialog
      })

      // 只负责赋值 + 打开
      this.operationData = data
      this.cloneDialog = true

      console.log('📦 [DEBUG] 设置操作数据后状态:', {
        cloneDialog: this.cloneDialog
      })
      console.log('📦 [DEBUG] handleCloneOperation 执行完成')
    },

    // 确认克隆操作
    async confirmCloneOperation() {
      console.log('✅ [DEBUG] confirmCloneOperation 被调用')
      console.log('✅ [DEBUG] 当前状态:', {
        busyFlag: this.__busyConfirmClone,
        cloneDialog: this.cloneDialog,
        cloneMode: this.cloneMode,
        customClonePath: this.customClonePath
      })

      if (this.__busyConfirmClone) {
        console.log('✅ [DEBUG] 克隆操作正在进行中，跳过')
        return
      }
      this.__busyConfirmClone = true

      try {
        console.log('✅ [DEBUG] 开始确认克隆操作')
        // 检查自定义模式下是否选择了目录
        if (this.cloneMode === 'custom' && !this.customClonePath) {
          console.log('✅ [DEBUG] 自定义模式下未选择目录')
          this.$store?.dispatch('snackbar/showSnackbar', {
            message: '请先选择保存目录',
            color: 'warning'
          })
          return
        }

        // 检查目标目录是否为空
        if (this.operationData && this.operationData.repo) {
          let targetPath
          if (this.cloneMode === 'quick') {
            let baseDir
            if (window.electron.platform === 'win32') {
              baseDir = await window.electron.getDocumentsPath()
            } else {
              baseDir = await window.electron.homeDir
            }
            targetPath = window.electron.path.join(baseDir, 'githave', this.operationData.repo)
          } else {
            targetPath = this.customClonePath
          }

          try {
            const exists = await window.electron.checkPathExists(targetPath)
            if (exists) {
              const files = await window.electron.fs.promises.readdir(targetPath)
              const validFiles = files.filter(
                (f) => f !== '.DS_Store' && f !== 'Thumbs.db' && f !== '.git' && f !== '.vscode'
              )
              if (validFiles.length > 0) {
                this.$store?.dispatch('snackbar/showSnackbar', {
                  message: '目标目录不为空，请清空该文件夹或选择其他目录',
                  color: 'error'
                })
                await window.electron.shell.openPath(targetPath)
                return
              }
            }
          } catch (error) {
            console.error('检查目录状态失败:', error)
          }
        }

        console.log('✅ [DEBUG] 关闭克隆弹窗，开始执行克隆操作')
        this.cloneDialog = false
        await this.executeCloneOperation(this.operationData)
      } finally {
        this.__busyConfirmClone = false
        console.log('✅ [DEBUG] confirmCloneOperation 执行完成')
      }
    },

    // 取消克隆操作
    cancelCloneOperation() {
      this.cloneDialog = false
      this.operationData = null
    },

    // 执行克隆仓库操作
    async executeCloneOperation(data) {
      const { github, owner, repo, branch = 'main', description } = data

      this.operationProgress = true
      this.progressText = '正在检查仓库状态...'
      this.progressValue = 10

      try {
        // 1. 检查仓库是否已存在
        const { listRepos } = await import('../service/api')
        const reposResponse = await listRepos()

        if (reposResponse.status === 200) {
          // 按repo.id降序排序，选择最新的仓库
          const matchingRepos = reposResponse.data.filter((r) => r.repo_url === github)
          if (matchingRepos.length > 0) {

            this.operationProgress = false
            this.progressValue = 0
            this.progressText = '正在处理...'

            // 显示重复克隆确认弹窗
            this.duplicateRepos = matchingRepos.sort((a, b) => b.id - a.id)
            this.duplicateCloneDialog = true
            return // 等待用户选择
          }
        }

        this.progressValue = 30

        // 2. 执行实际克隆操作
        return await this.performCloneOperation(
          github,
          owner,
          repo,
          branch,
          description
        )
      } catch (error) {
        this.operationData = null

        // 停止网络监控
        await this.stopNetworkMonitoring()

        this.operationProgress = false
        this.progressValue = 0
        this.progressText = '正在处理...'

        // 重置克隆相关状态
        this.cloneMode = 'quick'
        this.customClonePath = ''

        // 显示详细错误信息
        const errorMsg = error.response?.data?.message || error.message || '克隆仓库失败'
        this.$store?.dispatch('snackbar/showSnackbar', {
          message: `克隆仓库失败: ${errorMsg}`,
          color: 'error'
        })

        throw new Error(`克隆仓库失败: ${errorMsg}`)
      }
    },

    // 隐藏进度弹窗
    hideProgressDialog() {
      this.operationProgress = false
      this.$store?.dispatch('snackbar/showSnackbar', {
        message: '操作已转入后台运行',
        color: 'info'
      })
    },

    // 取消重复克隆
    cancelDuplicateClone() {
      this.duplicateCloneDialog = false
      this.duplicateRepos = []
      this.operationData = null
    },

    // 确认重复克隆
    async confirmDuplicateClone() {
      this.duplicateCloneDialog = false
      // 继续执行克隆操作
      await this.proceedWithClone()
    },

    // 取消仓库选择
    cancelRepoSelection() {
      this.repoSelectionDialog = false
      this.duplicateRepos = []
      this.selectedRepo = null
      this.operationData = null
    },

    // 确认仓库选择
    async confirmRepoSelection() {
      const operationData = this.operationData
      if (!operationData || !this.selectedRepo || this.__busyConfirmImport) return
      this.repoSelectionDialog = false
      const selectedRepo = this.selectedRepo
      this.duplicateRepos = []
      this.selectedRepo = null

      // 继续执行导入操作
      this.__busyConfirmImport = true
      try {
        await this.proceedWithImport(selectedRepo, operationData)
      } finally {
        this.__busyConfirmImport = false
      }
    },

    // 继续执行克隆操作
    async proceedWithClone() {
      const {
        github,
        owner,
        repo,
        branch = 'main',
        description
      } = this.operationData

      this.operationProgress = true

      try {
        // 执行实际克隆操作
        return await this.performCloneOperation(
          github,
          owner,
          repo,
          branch,
          description
        )
      } catch (error) {
        this.operationData = null

        // 停止网络监控
        await this.stopNetworkMonitoring()

        this.operationProgress = false
        this.progressValue = 0
        this.progressText = '正在处理...'

        // 重置克隆相关状态
        this.cloneMode = 'quick'
        this.customClonePath = ''

        // 显示详细错误信息
        const errorMsg = error.response?.data?.message || error.message || '克隆仓库失败'
        this.$store?.dispatch('snackbar/showSnackbar', {
          message: `克隆仓库失败: ${errorMsg}`,
          color: 'error'
        })

        throw new Error(`克隆仓库失败: ${errorMsg}`)
      }
    },

    // 继续执行导入操作
    async proceedWithImport(existingRepo, operationData) {
      const { download, filename } = operationData

      this.operationProgress = true

      try {
        // 执行下载和解压操作
        await this.downloadAndExtractIndex(existingRepo, download, filename)
      } catch (error) {
        this.operationData = null
        this.operationProgress = false
        this.progressValue = 0
        this.progressText = '正在处理...'

        this.$store?.dispatch('snackbar/showSnackbar', {
          message: `导入索引失败: ${error.message}`,
          color: 'error'
        })
      }
    },

    // 选择克隆目录
    async selectCloneDirectory() {
      try {
        const result = await window.electron.invoke('dialog:openDirectory', {
          defaultPath: this.customClonePath,
          properties: ['openDirectory']
        })

        if (!result.canceled && result.filePaths && result.filePaths.length > 0) {
          const selectedPath = result.filePaths[0]
          const fs = window.electron.fs
          const path = window.electron.path

          // 判断选中文件夹是否为空
          const folderContent = fs.readdirSync(selectedPath)
          if (folderContent.length === 0) {
            this.customClonePath = selectedPath
            this.$store?.dispatch('snackbar/showSnackbar', {
              message: '选中的文件夹为空，直接使用该目录。',
              color: 'info'
            })
          } else {
            // 文件夹不为空，自动创建子文件夹
            const safeName = this.operationData.repo.replace(/\./g, '').replace(/\.git$/, '')
            const newFolderPath = path.join(selectedPath, safeName)
            if (!fs.existsSync(newFolderPath)) {
              fs.mkdirSync(newFolderPath)
              this.$store?.dispatch('snackbar/showSnackbar', {
                message: `已自动创建 ${newFolderPath} 文件夹`,
                color: 'info'
              })
            }
            this.customClonePath = newFolderPath
          }
        }
      } catch (error) {
        console.error('选择目录失败:', error)
        this.$store?.dispatch('snackbar/showSnackbar', {
          message: '选择目录失败',
          color: 'error'
        })
      }
    },

    // 启动网络监控
    async startNetworkMonitoring() {
      try {
        // 启动网络监控
        await window.electron.startNetworkMonitor()

        // 显示网络速度区域
        this.networkSpeed.show = true

        // 监听网络速度更新
        window.electron.onNetworkSpeedUpdate((data) => {
          this.networkSpeed.downloadSpeed = data.downloadSpeed
          this.networkSpeed.uploadSpeed = data.uploadSpeed
          this.networkSpeed.downloadSpeedFormatted = data.downloadSpeedFormatted
          this.networkSpeed.uploadSpeedFormatted = data.uploadSpeedFormatted
          this.networkSpeed.interface = data.interface
        })
      } catch (error) {
        console.error('启动网络监控失败:', error)
      }
    },

    // 停止网络监控
    async stopNetworkMonitoring() {
      try {
        await window.electron.stopNetworkMonitor()
        window.electron.removeNetworkSpeedListener()
        this.networkSpeed.show = false
        // 重置网络速度数据
        this.networkSpeed.downloadSpeed = 0
        this.networkSpeed.uploadSpeed = 0
        this.networkSpeed.downloadSpeedFormatted = '0 B/s'
        this.networkSpeed.uploadSpeedFormatted = '0 B/s'
        this.networkSpeed.interface = ''
      } catch (error) {
        console.error('停止网络监控失败:', error)
      }
    },

    // 执行克隆仓库的公共方法
    async performCloneOperation(
      github,
      owner,
      repo,
      branch = 'main',
      description
    ) {
      // 检查自定义模式下是否选择了目录
      if (this.cloneMode === 'custom' && !this.customClonePath) {
        this.$store?.dispatch('snackbar/showSnackbar', {
          message: '请先选择保存目录',
          color: 'warning'
        })
        throw new Error('请先选择保存目录')
      }

      // 检查GitHub连接状态
      this.progressText = '正在检查GitHub连接状态...'
      this.progressValue = 10

      try {
        const proxyResult = await window.electron.getProxyConfig()
        if (proxyResult.success && proxyResult.test) {
          if (!proxyResult.test.success) {
            this.$store?.dispatch('snackbar/showSnackbar', {
              message: '⚠️ GitHub连接异常，请检查VPN或网络代理设置',
              color: 'warning'
            })
            // 继续执行，但给用户提示
          } else {
            this.$store?.dispatch('snackbar/showSnackbar', {
              message: '✅ GitHub连接正常，开始克隆仓库',
              color: 'success'
            })
          }
        }
      } catch (error) {
        console.warn('检查GitHub连接状态失败:', error)
        this.$store?.dispatch('snackbar/showSnackbar', {
          message: '⚠️ 无法检测GitHub连接状态，请确保网络正常',
          color: 'warning'
        })
      }

      // 启动网络监控
      await this.startNetworkMonitoring()

      // 确定本地路径
      this.progressText = '正在准备本地路径...'
      this.progressValue = 40

      let localPath
      if (this.cloneMode === 'quick') {
        // 快速克隆：根据系统类型使用不同的默认路径
        let baseDir
        if (window.electron.platform === 'win32') {
          // Windows系统使用Documents目录
          baseDir = await window.electron.getDocumentsPath()
        } else {
          // macOS和Linux使用用户主目录
          baseDir = window.electron.homeDir || (await window.electron.homeDir)
        }
        const path = window.electron.path
        localPath = path.join(baseDir, 'githave', repo)
      } else {
        // 自定义目录：使用用户选择的路径
        const path = window.electron.path
        localPath = path.join(this.customClonePath)
      }

      this.progressValue = 50

      // 构建仓库数据
      const repoData = {
        name: repo,
        repo_url: github,
        branch: branch,
        local_path: localPath,
        username: '',
        password: '',
        desc: description || `${owner}/${repo}`,
        pull: true // 执行克隆
      }


      // 执行克隆
      this.progressText = `正在克隆仓库 ${owner}/${repo}...`
      this.progressValue = 60

      const { createRepo } = await import('../service/api')
      const result = await createRepo(repoData)

      this.progressValue = 90

      if (result.status === 200 || result.status === 201) {

        this.progressValue = 100
        this.progressText = '克隆完成！'

        // 停止网络监控
        await this.stopNetworkMonitoring()

        const isImportFlow = this.operationData && this.operationData.route === 'import'
        console.info('[MainLayout] 仓库克隆成功')

        if (isImportFlow) {
          this.progressText = '仓库克隆完成，准备导入索引文件...'
          this.$store?.dispatch('snackbar/showSnackbar', {
            message: `仓库 ${owner}/${repo} 克隆完成，正在导入索引文件...`,
            color: 'info'
          })
        } else {
          const nonce = this.dialogNonce
          setTimeout(() => {
            if (nonce !== this.dialogNonce) return
            this.operationData = null
            this.operationProgress = false
            this.progressValue = 0
            this.progressText = '正在处理...'

            this.cloneMode = 'quick'
            this.customClonePath = ''
          }, 1500)

          this.$store?.dispatch('snackbar/showSnackbar', {
            message: `仓库 ${owner}/${repo} 克隆成功`,
            color: 'success'
          })

          window.dispatchEvent(
            new CustomEvent('repo-imported', {
              detail: { repoName: repo, repoUrl: github }
            })
          )

          setTimeout(() => {
            if (nonce === this.dialogNonce) this.$router.push('/repo')
          }, 2000)
        }

        return result.data
      } else {
        // 详细错误信息回显
        const errorMessage = result.data?.message || result.message || '克隆仓库失败'
        const errorDetails = result.data?.details || ''

        console.error('克隆仓库失败:', {
          status: result.status,
          message: errorMessage,
          details: errorDetails
        })

        // 停止网络监控
        await this.stopNetworkMonitoring()

        // 显示详细错误信息
        this.$store?.dispatch('snackbar/showSnackbar', {
          message: `❌ 克隆失败: ${errorMessage}${errorDetails ? ` (${errorDetails})` : ''}`,
          color: 'error'
        })

        throw new Error(`${errorMessage}${errorDetails ? ` - ${errorDetails}` : ''}`)
      }
    },

    // 下载和解压索引文件的公共方法
    async downloadAndExtractIndex(existingRepo, download, filename) {
      this.progressText = '正在下载索引文件...'
      this.progressValue = 60

      console.log('开始下载索引文件...')

      await this.startNetworkMonitoring()
      try {
        const { getFmConfig } = await import('../service/api')
        const configResponse = await getFmConfig()
        if (configResponse.status !== 200) {
          throw new Error('获取API配置失败')
        }

        const apiBaseUrl = normalizeApiUrl(configResponse.data.api_url_simple)
        const fullDownloadUrl = new URL(download, apiBaseUrl)
        const headers = {}
        if (fullDownloadUrl.origin === 'https://api.githave.com') {
          const authorization = readBearerOrEmpty()
          if (authorization) headers.Authorization = authorization
        }
        const response = await fetch(fullDownloadUrl, { headers, redirect: 'error' })
        if (response.status === 401 || response.status === 403) {
          throw new Error('请在客户端登录有权访问此索引的账号后重试')
        }
        if (!response.ok) {
          throw new Error(`下载失败: ${response.status} ${response.statusText}`)
        }

        const blob = await response.blob()
        console.log('下载完成，文件大小:', blob.size, 'bytes')

        this.progressValue = 75

        this.progressText = '正在处理文件...'
        const arrayBuffer = await blob.arrayBuffer()
        const uint8Array = new Uint8Array(arrayBuffer)
        const path = window.electron.path
        const tempDir = window.electron.tmpdir || (await window.electron.homeDir)
        const fileContent = new TextDecoder().decode(uint8Array.slice(0, 100))

        if (
          fileContent.toLowerCase().includes('<html') ||
          fileContent.toLowerCase().includes('<!doctype')
        ) {
          throw new Error('下载的文件是HTML页面，可能是访问权限问题或链接错误')
        }

        const magicBytes = uint8Array.slice(0, 3)
        const isGzip = magicBytes[0] === 0x1f && magicBytes[1] === 0x8b && magicBytes[2] === 0x08
        if (!isGzip) {
          throw new Error(
            `文件格式错误：期望tar.gz格式，但检测到的文件头为 [${Array.from(magicBytes)
              .map((b) => '0x' + b.toString(16).padStart(2, '0'))
              .join(', ')}]`
          )
        }

        this.progressValue = 85

        this.progressText = '正在解压索引文件...'
        const { ticket } = this.operationData

        const tempFilePath = path.join(tempDir, `githave-${ticket}.tar.gz`)
        await window.electron.fs.writeFileSync(tempFilePath, uint8Array, { flag: 'wx', mode: 0o600 })
        let backup
        try {
          const result = await window.electron.extractTarGz(ticket, String(existingRepo.id))
          if (!result.success) throw new Error(`解压失败: ${result.message}`)
          backup = result.backup
        } finally {
          try {
            await window.electron.fs.unlinkSync(tempFilePath)
          } catch (cleanupError) {
            console.warn('清理临时文件失败:', cleanupError)
          }
        }

        this.progressValue = 100
        this.progressText = '导入完成！'

        const nonce = this.dialogNonce
        setTimeout(() => {
          if (nonce !== this.dialogNonce) return
          this.operationData = null
          this.operationProgress = false
          this.progressValue = 0
          this.progressText = '正在处理...'
        }, 1500)

        this.$store?.dispatch('snackbar/showSnackbar', {
          message: `索引文件 ${filename} 导入成功，已解压到 ${existingRepo.name} 仓库${backup ? '。旧索引已保存在 ' + backup : ''}`,
          color: 'success'
        })

        setTimeout(() => {
          if (nonce === this.dialogNonce) this.$router.push('/scan')
        }, 2000)
      } finally {
        try {
          await this.stopNetworkMonitoring()
        } catch (e) {
          console.warn('停止索引下载网络监控失败:', e)
        }
      }
    },

    // 处理登录回调
    async handleAuthCallback(data) {
      if (data.route === 'auth-success' || (data.route === 'auth' && data.repo === 'success')) {
        const { token, user_id, username, email, verified } = data
        const isVerified = verified === 'true'

        if (token) {
          const loginData = {
            token: token,
            user_id: user_id,
            username: username,
            email: email,
            expires: Date.now() + 30 * 24 * 60 * 60 * 1000,
            loginTime: Date.now(),
            verified: isVerified
          }
          localStorage.setItem('githave_login_data', JSON.stringify(loginData))

          // spec-005: token → main 进程
          try {
            const { syncTokenToMain } = await import('@renderer/utils/githaveTokenSync.js')
            await syncTokenToMain(token)
          } catch (err) {
            console.warn('[login callback] syncTokenToMain failed:', err)
          }

          this.$store?.dispatch('snackbar/showSnackbar', {
            message: username ? `欢迎回来，${username}！` : 'GitHave登录成功！',
            color: 'success'
          })

          console.log('GitHave 登录成功')

          // 重要：广播登录成功事件给其他组件（如MemoryCard.vue）
          const loginSuccessEvent = new CustomEvent('githave-login-success', {
            detail: {
              type: 'githave-auth',
              success: true,
              user_id,
              username,
              email,
              token,
              expires: Date.now() + 30 * 24 * 60 * 60 * 1000,
              verified: isVerified
            }
          })
          window.dispatchEvent(loginSuccessEvent)
          console.log('已广播GitHave登录成功事件给其他组件')
        }
      }
    },

    // 标签页会话缓存管理
    getTabSessionStorageKey() {
      return this.isPrimaryWorkspaceWindow
        ? 'githave_tab_session'
        : `githave_tab_session:${this.workspaceTabSessionId}`
    },
    saveTabSession() {
      try {
        const sessionData = {
          tabs: this.openTabs.map((tab) => ({
            id: tab.id,
            title: tab.title,
            titleKey: tab.titleKey || null,
            titleSuffix: tab.titleSuffix || null,
            to: tab.to,
            icon: tab.icon,
            closable: tab.closable,
            history: tab.history,
            hasCustomTitle: tab.hasCustomTitle || false
          })),
          activeTabIndex: this.activeTabIndex,
          lastNavigatedTabId: this.lastNavigatedTabId,
          tabIdCounter: this.tabIdCounter,
          timestamp: Date.now()
        }

        localStorage.setItem(this.getTabSessionStorageKey(), JSON.stringify(sessionData))
        console.log('[TabSession] 标签页会话已保存，标签页数量:', this.openTabs.length)
      } catch (error) {
        console.error('[TabSession] 保存标签页会话失败:', error)
      }
    },

    // 从本地存储恢复标签页会话
    restoreTabSession() {
      const storageKey = this.getTabSessionStorageKey()
      try {
        const sessionDataStr = localStorage.getItem(storageKey)
        if (!sessionDataStr) {
          console.log('[TabSession] 没有找到保存的标签页会话数据')
          return false
        }

        const sessionData = JSON.parse(sessionDataStr)

        // 验证会话数据结构
        if (!sessionData || typeof sessionData !== 'object') {
          console.warn('[TabSession] 标签页会话数据结构无效')
          localStorage.removeItem(storageKey)
          return false
        }

        // 检查会话数据是否过期（7天）
        const maxAge = 7 * 24 * 60 * 60 * 1000 // 7天
        if (!sessionData.timestamp || Date.now() - sessionData.timestamp > maxAge) {
          console.log('[TabSession] 标签页会话数据已过期，清除缓存')
          localStorage.removeItem(storageKey)
          return false
        }

        // 恢复标签页
        if (sessionData.tabs && Array.isArray(sessionData.tabs) && sessionData.tabs.length > 0) {
          // 验证标签页数据结构
          const validTabs = sessionData.tabs.filter((tab) => {
            const isPaperclipTab = tab && tab.id === 'paperclip' &&
              (tab.to === '/paperclip' || /^\/paperclip\?mode=canvas&step=plan(?:&repoId=[A-Za-z0-9._-]{1,128})?$/.test(tab.to))
            return (
              tab &&
              typeof tab === 'object' &&
              (typeof tab.id === 'number' || isPaperclipTab) &&
              typeof tab.title === 'string' &&
              typeof tab.to === 'string'
            )
          })

          if (validTabs.length > 0) {
            this.openTabs = validTabs

            // 恢复计数器
            if (typeof sessionData.tabIdCounter === 'number') {
              const numericTabIds = validTabs
                .filter((tab) => typeof tab.id === 'number')
                .map((tab) => tab.id)
              this.tabIdCounter = Math.max(sessionData.tabIdCounter, 0, ...numericTabIds)
            }

            // 确保 activeTabIndex 在有效范围内
            const validActiveTab = Math.max(
              0,
              Math.min(sessionData.activeTabIndex || 0, validTabs.length - 1)
            )
            this.activeTabIndex = validActiveTab

            // 恢复最后导航的标签ID
            if (
              typeof sessionData.lastNavigatedTabId === 'number' ||
              sessionData.lastNavigatedTabId === 'paperclip'
            ) {
              this.lastNavigatedTabId = sessionData.lastNavigatedTabId
            }

            console.log('[TabSession] 标签页会话已恢复，标签页数量:', this.openTabs.length)
            return true
          } else {
            console.log('[TabSession] 没有有效的标签页可以恢复')
          }
        }

        return false
      } catch (error) {
        console.error('[TabSession] 恢复标签页会话失败:', error)
        // 清除损坏的会话数据
        try {
          localStorage.removeItem(storageKey)
        } catch (e) {
          console.error('[TabSession] 清除损坏的标签页会话数据失败:', e)
        }
        return false
      }
    },

    // 清除标签页会话缓存
    clearTabSession() {
      localStorage.removeItem(this.getTabSessionStorageKey())
      console.log('[TabSession] 标签页会话缓存已清除')
    },

    // 防抖保存标签页会话
    debouncedSaveTabSession() {
      if (this.sessionSaveTimer) {
        clearTimeout(this.sessionSaveTimer)
      }

      this.sessionSaveTimer = setTimeout(() => {
        // 检查数据是否发生变化
        const currentData = JSON.stringify({
          tabs: this.openTabs.map((tab) => ({
            id: tab.id,
            title: tab.title,
            titleKey: tab.titleKey || null,
            titleSuffix: tab.titleSuffix || null,
            to: tab.to,
            icon: tab.icon,
            closable: tab.closable,
            hasCustomTitle: tab.hasCustomTitle || false
          })),
          activeTabIndex: this.activeTabIndex,
          lastNavigatedTabId: this.lastNavigatedTabId,
          tabIdCounter: this.tabIdCounter
        })

        if (currentData !== this.lastSaveData) {
          this.saveTabSession()
          this.lastSaveData = currentData
        } else {
          console.log('[TabSession] 标签页数据未变化，跳过保存')
        }

        this.sessionSaveTimer = null
      }, 1000) // 1秒防抖延迟
    },

    // 标签页状态管理方法
    saveTabState(tabId, stateData) {
      try {
        console.log(`[TabState] 保存标签页 ${tabId} 的状态:`, stateData)
        this.tabStates.set(tabId, {
          ...stateData,
          timestamp: Date.now()
        })
      } catch (error) {
        console.error(`[TabState] 保存标签页 ${tabId} 状态失败:`, error)
      }
    },

    getTabState(tabId) {
      try {
        const state = this.tabStates.get(tabId)
        if (state) {
          console.log(`[TabState] 获取标签页 ${tabId} 的状态:`, state)
          return state
        }
        console.log(`[TabState] 标签页 ${tabId} 没有保存的状态`)
        return null
      } catch (error) {
        console.error(`[TabState] 获取标签页 ${tabId} 状态失败:`, error)
        return null
      }
    },

    clearTabState(tabId) {
      try {
        if (this.tabStates.has(tabId)) {
          this.tabStates.delete(tabId)
          console.log(`[TabState] 已清除标签页 ${tabId} 的状态`)
        }
      } catch (error) {
        console.error(`[TabState] 清除标签页 ${tabId} 状态失败:`, error)
      }
    },

    clearAllTabStates() {
      try {
        this.tabStates.clear()
        console.log('[TabState] 已清除所有标签页状态')
      } catch (error) {
        console.error('[TabState] 清除所有标签页状态失败:', error)
      }
    },

    // 标签页操作完成后恢复剪切板监听
    onTabOperationComplete() {
      console.log('标签页操作完成，触发剪切板监听恢复')
      // 延迟一点时间确保组件已经重新挂载
      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('githave:restore-clipboard'))
      }, 100)
    }
  },
  watch: {
    workspaceAvailable(available) {
      if (available) this.refreshWorkspace()
      else this.projects.invalidate()
    },
    'projects.selected'(repo, previous, onCleanup) {
      let active = true
      onCleanup(() => { active = false })
      this.projects.index = ''
      if (repo) readIndexStatus(repo).then(status => {
        if (active && this.workspaceAvailable) this.projects.index = status
      })
    },
    isCompactMode: {
      immediate: true,
      handler: async function (val) {
        await window.electron.setZoomFactor(val ? 0.8 : 0.92)
        // 可选：强制刷新布局
        window.dispatchEvent(new Event('resize'))
      }
    },
    navItems: {
      handler: 'saveNavState',
      deep: true
    },
    // 监听 healthState，一旦变为 'no' 就弹出气泡
    healthState(newVal) {
      if (newVal === 'no' && !this.paper) {
        this.showConfigSnackbar = true
      }
    },
    // 监听路由变化，自动保存导航历史和更新标签页状态
    $route(to, from) {
      if (to.name === 'start' && from.name && from.name !== 'start') this.refreshWorkspace()
      if (to.name === 'onboarding') return
      // 避免初始化时的重复记录
      if (!from.name) {
        return
      }

      // 构造导航项数据
      const navigationItem = {
        title: to.meta?.title || to.name || '未知页面',
        to: to.path,
        icon: to.meta?.icon || 'mdi-file-document-outline',
        timestamp: Date.now(),
        type: 'route-change',
        standalone: to.meta?.standalone || false
      }

      // 保存到导航历史（会自动过滤不需要保存的路由）
      this.saveNavigationToHistory(navigationItem)

      // 更新当前激活的标签页索引（支持重复路由：优先匹配最近导航的tab，否则选择最后一个匹配项）
      const matches = this.openTabs.map((t, i) => ({ t, i })).filter((x) => x.t.to === (to.fullPath || to.path))
      if (matches.length > 0) {
        const byLast = matches.find((m) => m.t.id === this.lastNavigatedTabId)
        this.activeTabIndex = byLast ? byLast.i : matches[matches.length - 1].i
      }

      // 将本次路由变更记录到当前活动标签的历史堆栈（确保实例内导航可被后退/前进）
      const activeTab = this.openTabs[this.activeTabIndex]
      if (activeTab) {
        // 对于finder路由，不覆盖已有的自定义标题（防止覆盖FileBrowser组件设置的标题）
        if (to.name === 'finder' && activeTab.hasCustomTitle) {
          // 如果是finder路由且已有自定义标题，则保持不变
          console.log('保持finder路由的自定义标题:', activeTab.title)
        } else {
          // 动态更新当前标签的标题（统一按路由规则）
          activeTab.title = this.buildTabTitleFromRoute(to)
          activeTab.titleKey = this.buildTabTitleKeyFromRoute(to)
        }
        if (!activeTab.history) {
          activeTab.history = { stack: [], index: -1 }
        }
        const full = to.fullPath || to.path
        const currentEntry = activeTab.history.stack[activeTab.history.index] || null
        // 如果路由等于当前索引指向的条目，则说明是切换标签/后退/前进导致的渲染，不记录
        if (currentEntry !== full) {
          // 若存在前进分支，先截断
          if (activeTab.history.index < activeTab.history.stack.length - 1) {
            activeTab.history.stack = activeTab.history.stack.slice(0, activeTab.history.index + 1)
          }
          activeTab.history.stack.push(full)
          activeTab.history.index = activeTab.history.stack.length - 1
          activeTab.to = full
        }

        // 自动保存标签页会话
        this.debouncedSaveTabSession()
      }
    }
  },
  async mounted() {
    let bootstrapTransferId = null
    const workspaceTabs = window.githaveWorkspaceTabs
    if (workspaceTabs) {
      const bootstrap = await workspaceTabs.getBootstrap().catch(() => null)
      if (bootstrap?.ok) {
        this.workspaceTabSessionId = bootstrap.sessionId
        this.isPrimaryWorkspaceWindow = bootstrap.isPrimary === true
        bootstrapTransferId = bootstrap.transferId || null
      }
      this.workspaceTabTransferCompletedRemover = workspaceTabs.onTransferCompleted(
        this.onWorkspaceTabTransferCompleted
      )
    }

    if (this.layoutDisposed) return

    // 独立窗口优先接收 Main 注入的标签；刷新时令牌已消费，则恢复自己的窗口会话。
    const bootstrapReceived = bootstrapTransferId
      ? await this.receiveWorkspaceTabTransfer(bootstrapTransferId, 0)
      : false
    const sessionRestored = bootstrapReceived || this.restoreTabSession()

    if (!sessionRestored) {
      // 会话恢复失败，使用默认初始化
      this.initializeDefaultTab()
    } else {
      // 同步 router 到当前激活 tab 的路径——否则 v-tabs 选中 C 但 router-view
      // 还停在 redirect 的 /start，导致点击其他 tab 时若目标路径恰为当前路径，
      // Vue Router 视为重复导航不更新 view
      const activeTab = this.openTabs[this.activeTabIndex]
      if (activeTab) {
        const target = activeTab.history?.stack?.[activeTab.history.index] || activeTab.to
        if (target && target !== (this.$route.fullPath || this.$route.path)) {
          this.lastNavigatedTabId = activeTab.id
          this.$router.push(target).catch((err) => {
            console.warn('[TabSession] 恢复激活标签路由失败:', err)
          })
        }
      }
    }

    // 初始化导航历史
    this.initializeFromSavedNavigation()

    // 初始化主题设置
    this.detectSystemTheme()

    // 实时监听系统主题变化，始终跟随系统主题
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', this.detectSystemTheme)
    window.addEventListener('repo-imported', this.refreshWorkspace)

    const storedNavState = localStorage.getItem('navState')
    if (storedNavState) {
      const navState = JSON.parse(storedNavState)
      this.navItems.forEach((item) => {
        if (item.children && Object.prototype.hasOwnProperty.call(navState, item.title)) {
          item.expanded = navState[item.title]
        }
      })
    }

    const storedCompact = localStorage.getItem('isCompactMode')
    if (storedCompact !== null) {
      this.isCompactMode = storedCompact === 'true'
      await window.electron.setZoomFactor(this.isCompactMode ? 0.8 : 0.92)
    }

    // 监听协议回调
    if (window.electron && window.electron.onProtocolUrl) {
      this.protocolUrlRemover = window.electron.onProtocolUrl(this.handleProtocolCallback, true)
    }

    // 监听子页面发出的标签标题更新事件
    window.addEventListener('tabs:set-title', this.onSetTabTitle)

    // 监听新增标签页事件
    window.addEventListener('addNewTab', this.onAddNewTab)

    // 监听标签页操作完成事件，恢复剪切板监听
    window.addEventListener('githave:tab-operation-complete', this.onTabOperationComplete)

    // 添加页面刷新/关闭时的会话保存
    window.addEventListener('beforeunload', () => {
      this.saveTabSession()
    })

    // 取消通过全局 store 同步标题的逻辑，改由路由自身管理

    // 初始化 tabs 翻页可用状态
    this.$nextTick(() => {
      this.updateTabsScrollState()
      // 监听窗口大小变化以更新可用状态
      window.addEventListener('resize', this.updateTabsScrollState)
    })
  }
}
</script>

<style scoped>
.drag-region {
  -webkit-app-region: drag;
  .no-drag-region,
  v-tooltip,
  v-switch,
  v-btn {
    -webkit-app-region: no-drag;
  }
}

.custom-main {
  position: relative;
}

.paperclip-resource-waiting {
  display: grid;
  width: 100%;
  height: 100%;
  min-height: 240px;
  align-content: center;
  justify-items: center;
  gap: 12px;
  padding: 24px;
  color: rgb(var(--v-theme-on-surface));
  text-align: center;
  background: rgb(var(--v-theme-surface));
}

.paperclip-resource-activate {
  padding: 10px 18px;
  color: rgb(var(--v-theme-on-primary));
  cursor: pointer;
  background: rgb(var(--v-theme-primary));
  border: 0;
  border-radius: 8px;
}

.paperclip-resource-activate:focus-visible {
  outline: 3px solid rgb(var(--v-theme-primary));
  outline-offset: 3px;
}

/* 隐藏所有滚动条 */
:deep(*) {
  scrollbar-width: none !important; /* Firefox */
  -ms-overflow-style: none !important; /* IE和Edge */
}

:deep(*::-webkit-scrollbar) {
  display: none !important; /* Chrome, Safari, Opera */
  width: 0 !important;
  height: 0 !important;
}

/* 确保主要容器的滚动条也被隐藏 */
:deep(.v-main),
:deep(.v-container),
:deep(.v-navigation-drawer),
:deep(.loading-container),
:deep(.service-logs-content),
:deep(.log-container) {
  scrollbar-width: none !important;
  -ms-overflow-style: none !important;
}

:deep(.v-main::-webkit-scrollbar),
:deep(.v-container::-webkit-scrollbar),
:deep(.v-navigation-drawer::-webkit-scrollbar),
:deep(.loading-container::-webkit-scrollbar),
:deep(.service-logs-content::-webkit-scrollbar),
:deep(.log-container::-webkit-scrollbar) {
  display: none !important;
  width: 0 !important;
  height: 0 !important;
}

.v-list-group__items .v-list-item {
  padding-left: 32px !important;
}

.active-link {
  background-color: rgba(var(--v-theme-primary), 0.12);
}

:deep(.v-navigation-drawer .v-list-item-title) {
  font-size: 0.8rem !important;
}
:deep(.v-main) {
  :deep(.v-container) {
    height: calc(100vh - 60px);
    overflow-y: auto;
  }
}

/* 紧凑模式样式 */
.compact-btn {
  width: 32px !important;
  height: 32px !important;
  min-width: 32px !important;
}

.compact-switch {
  transform: scale(0.85);
  margin-right: -8px !important;
}

/* 减少chip之间的间距 */
.v-chip.ml-1 {
  margin-left: 6px !important;
  margin-right: 2px !important;
  font-size: 0.75rem !important;
  height: 24px !important;
}

/* 减少按钮间距 */
.v-btn.ml-1 {
  margin-left: 6px !important;
}

/* 标签栏样式 */
.tabs-toolbar {
  display: flex;
  align-items: center;
  height: 40px;
  border-bottom: 1px solid rgba(var(--v-theme-outline), 0.12);
  background-color: rgba(var(--v-theme-surface), 1);
  position: sticky;
  top: 0;
  z-index: 200; /* 保证覆盖侧边抽屉 */
}

.tabs-native-drag-rail {
  position: absolute;
  z-index: 3;
  top: 0;
  right: 0;
  left: 0;
  height: 7px;
  pointer-events: auto;
  user-select: none;
  -webkit-app-region: drag;
}

.tabs-toolbar.dark-toolbar {
  background-color: rgba(var(--v-theme-surface), 1);
}

.tabs-toolbar.macos-toolbar {
  padding-left: 200px;
}

.tabs-container {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  min-width: 0;
  width: 100%;
}

.tabs-wrapper {
  flex: 1 1 auto;
  min-width: 0;
  -webkit-app-region: no-drag;
}

/* Tabs总宽度限制与滚动翻页区域 */
.tabs-scroll-wrapper {
  display: flex;
  align-items: center;
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  -webkit-app-region: no-drag;
}
.tabs-viewport {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  -webkit-app-region: no-drag;
}

.tabs-toolbar-actions {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 0;
  height: 32px;
  margin-left: 4px;
  padding: 0 2px;
  border-left: 1px solid rgba(var(--v-theme-outline), 0.12);
  -webkit-app-region: no-drag;
}

.tabs-add-menu {
  min-width: 220px;
  max-width: min(320px, 80vw);
}

/* 标签再多也不能进入这块物理留白；它只负责命中原生窗口拖拽。 */
.tabs-window-drag-handle {
  flex: 0 0 clamp(56px, 7vw, 112px);
  align-self: stretch;
  min-width: 56px;
  pointer-events: auto;
  user-select: none;
  -webkit-app-region: drag;
}

.tab-item {
  /* 自适应内容宽度：不强制最小/最大宽度，按内容伸缩 */
  min-width: 0 !important;
  max-width: none !important;
  height: 32px !important;
  padding: 0 8px;
  flex: 0 0 auto; /* 不占据剩余空间，按内容渲染 */
}

.tab-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 0 0 auto; /* 跟随内容宽度 */
  font-size: 0.875rem;
}

.tab-close-btn {
  opacity: 0.7;
  transition: opacity 0.2s;
}

.tab-close-btn:hover {
  opacity: 1;
}

.empty-tabs {
  flex: 1 1 auto;
  align-self: stretch;
  padding: var(--gh-space-2) var(--gh-space-4);
  display: flex;
  align-items: center;
  min-width: 48px;
  user-select: none;
  -webkit-app-region: drag;
}

.empty-tabs > span {
  pointer-events: none;
}

.toolbar-right {
  display: flex;
  align-items: center;
  gap: var(--gh-space-2);
}

.theme-chip {
  font-size: 0.75rem !important;
}

.theme-chip-text {
  margin-left: 4px;
}

/* 加载页面样式 */
.loading-container {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: calc(100vh - 64px);
  padding: var(--gh-space-6);
}

/* 标签页切换loading覆盖层样式 */
.tab-switching-overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: rgba(var(--v-theme-surface), 0.9);
  backdrop-filter: blur(2px);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 1000;
}

.tab-switching-content {
  text-align: center;
  padding: var(--gh-space-6);
  border-radius: var(--gh-radius-lg);
  background-color: rgba(var(--v-theme-surface), 0.95);
  box-shadow: var(--gh-shadow-md);
}

.loading-content {
  text-align: center;
  max-width: 600px;
  width: 100%;
}

.service-status {
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-3);
  margin: var(--gh-space-6) 0;
}

.status-item {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  padding: var(--gh-space-2) var(--gh-space-4);
  background-color: rgba(var(--v-theme-surface-variant), 0.1);
  border-radius: var(--gh-radius-lg);
  font-size: var(--gh-text-sm);
}

.skeleton-container {
  max-width: 300px;
  margin: 0 auto;
}

/* 服务日志样式 */
.service-logs {
  border: 1px solid rgba(var(--v-theme-outline), 0.2);
  border-radius: var(--gh-radius-lg);
  padding: var(--gh-space-3);
  background-color: rgba(var(--v-theme-surface-variant), 0.05);
}

.log-container {
  max-height: 200px;
  overflow-y: auto;
  font-family: var(--gh-font-mono);
  font-size: 12px;
  width: 100%;
  min-width: 500px;
}

/* 重启对话框中的服务日志样式 */
.service-logs-container {
  border: 1px solid rgba(var(--v-theme-outline), 0.2);
  border-radius: var(--gh-radius-lg);
  background-color: rgba(var(--v-theme-surface-variant), 0.05);
  margin-top: var(--gh-space-4);
}

.service-logs-header {
  display: flex;
  align-items: center;
  padding: var(--gh-space-3) var(--gh-space-4) var(--gh-space-2);
  border-bottom: 1px solid rgba(var(--v-theme-outline), 0.1);
}

.service-logs-title {
  font-size: 0.875rem;
  font-weight: 500;
  color: rgba(var(--v-theme-on-surface), 0.87);
}

.service-logs-content {
  max-height: 200px;
  overflow-y: auto;
  padding: var(--gh-space-2) var(--gh-space-4) var(--gh-space-3);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
}

.service-log-entry {
  display: flex;
  align-items: center;
  padding: var(--gh-space-1) 0;
  gap: var(--gh-space-2);
}

.service-log-entry .log-time {
  color: rgba(var(--v-theme-on-surface), 0.6);
  font-size: 11px;
  min-width: 60px;
  flex-shrink: 0;
}

.service-log-entry .log-icon {
  flex-shrink: 0;
}

.service-log-entry .log-message {
  flex: 1;
  word-break: break-word;
}

.service-log-entry.log-info .log-message {
  color: rgb(var(--v-theme-info));
}

.service-log-entry.log-error .log-message {
  color: rgb(var(--v-theme-error));
}

.service-log-entry.log-success .log-message {
  color: rgb(var(--v-theme-success));
}

/* 滚动条样式 */
.service-logs-content::-webkit-scrollbar {
  width: 6px;
}

.service-logs-content::-webkit-scrollbar-track {
  background: rgba(var(--v-theme-outline), 0.1);
  border-radius: 3px;
}

.service-logs-content::-webkit-scrollbar-thumb {
  background: rgba(var(--v-theme-outline), 0.3);
  border-radius: 3px;
}

.service-logs-content::-webkit-scrollbar-thumb:hover {
  background: rgba(var(--v-theme-outline), 0.5);
}

.log-entry {
  display: flex;
  align-items: center;
  padding: 4px 0;
  border-bottom: 1px solid rgba(var(--v-theme-outline), 0.1);
}

.log-entry:last-child {
  border-bottom: none;
}

.log-service {
  font-weight: bold;
  margin-right: 8px;
  min-width: 40px;
}

.log-message {
  flex: 1;
  margin-right: 8px;
}

.log-time {
  color: rgba(var(--v-theme-on-surface), 0.6);
  font-size: 11px;
  min-width: 60px;
  text-align: right;
}

.log-info {
  color: rgb(var(--v-theme-info));
}

.log-error {
  color: rgb(var(--v-theme-error));
}

.log-success {
  color: rgb(var(--v-theme-success));
}

/* 自定义工具栏样式 */
.custom-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  height: 40px;
  padding: 0 10px;
  background-color: #f5f5f5;
  border-bottom: 1px solid #e0e0e0;
  user-select: none;
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 100;
}

/* 侧边抽屉层级略低于顶部标签栏 */
:deep(.app-drawer) {
  z-index: 150 !important;
}

.dark-toolbar {
  background-color: #1e1e1e;
  border-bottom: 1px solid #333;
}

.toolbar-left {
  display: flex;
  align-items: center;
  flex: 1;
  margin-left: 20%;
}

.toolbar-nav-buttons {
  display: flex;
  gap: 4px;
}

.toolbar-title {
  font-size: 1rem;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 200px;
  user-select: none;
  pointer-events: none;
}

.toolbar-center {
  display: flex;
  align-items: center;
  justify-content: center;
  margin-left: 30%;
  flex: 4;
}

.status-chips {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.status-chip {
  height: 20px !important;
  padding: 0 4px !important;
}

.toolbar-right {
  display: flex;
  align-items: center;
  flex: 1;
  justify-content: flex-end;
}

.theme-chip {
  height: 20px !important;
}

.toolbar-actions {
  display: flex;
  gap: 2px;
}

.toolbar-btn {
  margin: 0 !important;
  padding: 0 !important;
}

.chip-text {
  font-size: 0.7rem;
  margin-left: 2px;
}

/* RouterView容器样式 */
.router-view-container {
  width: 100%;
  height: 100%;
  position: relative;
}

:deep(.v-chip) {
  .theme-chip-text {
    color: #ff6200 !important;
  }
}

@media (prefers-color-scheme: dark) {
  :deep(.v-chip) .theme-chip-text {
    color: #fff !important;
  }
}
/* =========================================================
   Premium High-End UIUX Override Layer (OpenAI / Apple / Arc)
   Mapped Skills: distill, quieter, high-end-visual-design, animate, impeccable, minimalist-ui
   ========================================================= */

/* 1. App Level Background & Glassmorphism */
:deep(.v-application) {
  background-color: var(--gh-bg-0) !important;
}

/* 2. Navigation Drawer (Sidebar) [distill, quieter] */
:deep(.v-navigation-drawer) {
  background: rgba(var(--v-theme-surface), 0.5) !important;
  backdrop-filter: blur(24px) saturate(1.2);
  -webkit-backdrop-filter: blur(24px) saturate(1.2);
  border-right: 1px solid rgba(var(--v-theme-outline), 0.08) !important;
}

/* Sidebar Hover / Active Feedback (Island Pills) [high-end-visual-design, animate] */
:deep(.v-list) {
  padding: 12px 8px !important;
}
:deep(.v-list-item) {
  margin: 0 4px 4px 4px !important;
  border-radius: 8px !important;
  padding: 0 !important;
  min-height: 40px !important;
  display: flex !important;
  justify-content: center !important;
  align-items: center !important;
  transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1) !important;
}

:deep(.v-list-item__prepend) {
  display: flex !important;
  justify-content: center !important;
  align-items: center !important;
  margin: 0 !important;
}

:deep(.v-list-item__spacer) {
  display: none !important;
}

/* Completely kill Ripple effect logic [distill] */
:deep(.v-ripple__container) {
  display: none !important;
}
:deep(.v-list-item__overlay) {
  display: none !important;
  opacity: 0 !important;
}

:deep(.v-list-item:hover) {
  background-color: rgba(var(--v-theme-on-surface), 0.04) !important;
  transform: scale(0.98);
}

:deep(.v-list-item.active-link) {
  background-color: var(--gh-bg-1) !important;
  box-shadow:
    0 1px 3px rgba(0, 0, 0, 0.05),
    0 0 0 1px rgba(var(--v-theme-outline), 0.08) !important;
  transform: scale(1);
}

/* Adjust Sidebar Icon sizes [baseline-ui] */
:deep(.v-list-item__prepend > .v-icon) {
  font-size: 1.1rem !important;
  opacity: 0.8;
}
:deep(.v-list-item.active-link .v-list-item__prepend > .v-icon) {
  opacity: 1;
  color: var(--gh-brand) !important;
}

/* 3. Top Floating Tabs (Arc Browser Aesthetic) [impeccable, typeset] */
.tabs-toolbar {
  background: rgba(var(--v-theme-surface), 0.65) !important;
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  border-bottom: 1px solid rgba(var(--v-theme-outline), 0.06) !important;
}
.tabs-toolbar.dark-toolbar {
  background: rgba(30, 30, 30, 0.65) !important;
}

/* Eradicate the sliding line */
:deep(.v-tab__slider) {
  display: none !important;
}

.tab-item {
  margin: 4px 2px !important;
  border-radius: 6px !important;
  transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1) !important;
  opacity: 1 !important;
}

:deep(.v-tab--selected) {
  background: var(--gh-bg-0) !important;
  box-shadow:
    0 1px 4px rgba(0, 0, 0, 0.06),
    0 0 0 1px rgba(var(--v-theme-outline), 0.06) !important;
  transform: scale(1.02);
}
:deep(.v-tab:not(.v-tab--selected)) {
  color: rgba(var(--v-theme-on-surface), 0.6) !important;
}
:deep(.v-tab:not(.v-tab--selected):hover) {
  background: rgba(var(--v-theme-on-surface), 0.04) !important;
  color: rgba(var(--v-theme-on-surface), 0.9) !important;
}

/* 4. Minimalist Loading Overlays [minimalist-ui, polish] */
.loading-container {
  background: rgba(var(--v-theme-surface), 0.2) !important;
  backdrop-filter: blur(40px) saturate(1.8);
  -webkit-backdrop-filter: blur(40px) saturate(1.8);
}
.tab-switching-overlay {
  background-color: transparent !important;
  backdrop-filter: blur(12px) !important;
}
.tab-switching-content {
  background-color: transparent !important;
  box-shadow: none !important;
}

/* 5. High-end Modals Integration [critique, high-end-visual-design] */
:deep(.v-overlay__content > .v-card),
:deep(.ant-modal-content) {
  border-radius: 16px !important;
  box-shadow:
    0 24px 64px rgba(0, 0, 0, 0.15),
    0 0 0 1px rgba(var(--v-theme-outline), 0.08) !important;
  background: rgba(var(--v-theme-surface), 0.9) !important;
  backdrop-filter: blur(40px) saturate(2);
  -webkit-backdrop-filter: blur(40px) saturate(2);
}

:deep(.v-card-title),
:deep(.ant-modal-title) {
  font-family: var(--gh-font-sans);
  font-weight: 600 !important;
  letter-spacing: -0.01em;
}

:deep(.v-btn--variant-outlined) {
  border: 1px solid rgba(var(--v-theme-outline), 0.15) !important;
  border-radius: 8px !important;
  transition: all 0.2s ease !important;
  background: var(--gh-bg-0) !important;
}
:deep(.v-btn--variant-outlined:hover) {
  background: rgba(var(--v-theme-on-surface), 0.04) !important;
}

:deep(.v-alert) {
  border-radius: 8px !important;
  border: 1px solid rgba(var(--v-theme-outline), 0.1) !important;
  background: rgba(var(--v-theme-surface-variant), 0.2) !important;
}
</style>
