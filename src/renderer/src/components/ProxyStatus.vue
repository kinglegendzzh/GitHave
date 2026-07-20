<template>
  <div class="proxy-status">
    <!-- 只显示图标按钮 -->
    <v-icon
      :color="proxyChipColor"
      :icon="proxyChipIcon"
      size="small"
      @click="showProxyDialog = true"
    >
    </v-icon>

    <!-- 代理详情对话框 -->
    <v-dialog v-model="showProxyDialog" max-width="600px">
      <v-card>
        <v-card-title class="d-flex align-center pa-4">
          <v-icon :color="proxyChipColor" class="mr-2" size="small">
            {{ proxyChipIcon }}
          </v-icon>
          <span class="text-h6">{{ $t('subviews.proxy.githubTitle') }}</span>
          <v-spacer></v-spacer>
          <v-chip :color="proxyChipColor" variant="flat" size="small">
            {{ proxyStatusText }}
          </v-chip>
        </v-card-title>

        <v-card-text class="pa-4">
          <div class="mb-4">
            <v-alert
              :type="connectionTest?.success ? 'success' : 'warning'"
              variant="tonal"
              density="compact"
              class="mb-3"
            >
              {{ connectionTest?.success ? $t('subviews.proxy.githubOk') : $t('subviews.proxy.githubFail') }}
            </v-alert>

            <div v-if="proxyConfig.detected" class="proxy-details">
              <div class="mb-3">
                <div class="d-flex align-center mb-2">
                  <v-icon size="small" class="mr-2">mdi-vpn</v-icon>
                  <strong>{{ $t('subviews.proxy.detectedProxy') }}</strong>
                </div>
                <v-chip
                  :color="getProxyToolColor(proxyConfig.http)"
                  variant="flat"
                  size="small"
                  class="mr-2"
                >
                  {{ getProxyToolName(proxyConfig.http) }}
                </v-chip>
              </div>

              <div class="mb-3">
                <div class="d-flex align-center mb-2">
                  <v-icon size="small" class="mr-2">mdi-web</v-icon>
                  <strong>{{ $t('subviews.proxy.httpProxy') }}</strong>
                </div>
                <v-text-field
                  :model-value="proxyConfig.http || $t('subviews.proxy.notSet')"
                  readonly
                  variant="outlined"
                  density="compact"
                  prepend-inner-icon="mdi-link"
                ></v-text-field>
              </div>

              <div class="mb-3">
                <div class="d-flex align-center mb-2">
                  <v-icon size="small" class="mr-2">mdi-lock</v-icon>
                  <strong>{{ $t('subviews.proxy.httpsProxy') }}</strong>
                </div>
                <v-text-field
                  :model-value="proxyConfig.https || $t('subviews.proxy.notSet')"
                  readonly
                  variant="outlined"
                  density="compact"
                  prepend-inner-icon="mdi-lock"
                ></v-text-field>
              </div>
            </div>

            <div v-else class="no-proxy-info">
              <div class="d-flex align-center mb-3">
                <v-icon color="info" size="small" class="mr-2">mdi-information</v-icon>
                <strong>{{ $t('subviews.proxy.directMode') }}</strong>
              </div>
              <p class="text-body-2 text-grey-600 mb-2">
                {{ $t('subviews.proxy.directHint') }}
              </p>
              <v-list density="compact" class="pa-0">
                <v-list-item class="px-0">
                  <template #prepend>
                    <v-icon size="small" class="mr-2">mdi-check-circle-outline</v-icon>
                  </template>
                  <v-list-item-title class="text-body-2">{{ $t('subviews.proxy.checkSysProxy') }}</v-list-item-title>
                </v-list-item>
                <v-list-item class="px-0">
                  <template #prepend>
                    <v-icon size="small" class="mr-2">mdi-check-circle-outline</v-icon>
                  </template>
                  <v-list-item-title class="text-body-2">{{ $t('subviews.proxy.checkFirewall') }}</v-list-item-title>
                </v-list-item>
                <v-list-item class="px-0">
                  <template #prepend>
                    <v-icon size="small" class="mr-2">mdi-check-circle-outline</v-icon>
                  </template>
                  <v-list-item-title class="text-body-2">{{ $t('subviews.proxy.checkNetwork') }}</v-list-item-title>
                </v-list-item>
              </v-list>
            </div>
          </div>

          <!-- GitHub连接测试结果 -->
          <div v-if="connectionTest" class="connection-test">
            <v-divider class="mb-3"></v-divider>
            <div class="d-flex align-center mb-2">
              <v-icon
                :color="connectionTest.success ? 'success' : 'error'"
                size="small"
                class="mr-2"
              >
                {{ connectionTest.success ? 'mdi-check-circle' : 'mdi-alert-circle' }}
              </v-icon>
              <strong>{{ $t('subviews.proxy.testLabel') }}</strong>
              <v-spacer></v-spacer>
              <v-chip
                :color="connectionTest.success ? 'success' : 'error'"
                variant="flat"
                size="small"
              >
                {{ connectionTest.successRate?.toFixed(1) || 0 }}%
              </v-chip>
            </div>
            <p class="text-body-2 mb-3">{{ connectionTest.message }}</p>

            <!-- 详细测试结果 -->
            <div
              v-if="connectionTest.details && connectionTest.details.length > 0"
              class="test-details"
            >
              <v-expansion-panels variant="accordion" density="compact">
                <v-expansion-panel>
                  <v-expansion-panel-title>
                    <div class="d-flex align-center">
                      <v-icon size="small" class="mr-2">mdi-details</v-icon>
                      <span>{{ $t('subviews.proxy.testDetails') }}</span>
                    </div>
                  </v-expansion-panel-title>
                  <v-expansion-panel-text>
                    <div class="test-details-list">
                      <div
                        v-for="detail in connectionTest.details"
                        :key="detail.name"
                        class="test-detail-item d-flex align-center mb-2"
                      >
                        <v-icon
                          :color="detail.success ? 'success' : 'error'"
                          size="small"
                          class="mr-2"
                        >
                          {{ detail.success ? 'mdi-check-circle' : 'mdi-close-circle' }}
                        </v-icon>
                        <div class="flex-grow-1">
                          <div class="text-body-2 font-weight-medium">{{ detail.name }}</div>
                          <div class="text-caption text-grey-600">{{ detail.message }}</div>
                        </div>
                        <v-chip
                          v-if="detail.statusCode"
                          :color="detail.success ? 'success' : 'error'"
                          variant="outlined"
                          size="x-small"
                        >
                          {{ detail.statusCode }}
                        </v-chip>
                      </div>
                    </div>
                  </v-expansion-panel-text>
                </v-expansion-panel>
              </v-expansion-panels>
            </div>
          </div>
        </v-card-text>

        <v-card-actions class="pa-4 pt-0">
          <v-btn
            color="primary"
            variant="outlined"
            size="small"
            :loading="isDetecting"
            prepend-icon="mdi-refresh"
            @click="reDetectProxy"
          >
            {{ $t('subviews.proxy.retest') }}
          </v-btn>
          <v-btn
            color="info"
            variant="outlined"
            size="small"
            prepend-icon="mdi-bug"
            @click="debugProxy"
          >
            {{ $t('subviews.proxy.debugInfo') }}
          </v-btn>
          <v-spacer></v-spacer>
          <v-btn color="grey" variant="text" size="small" @click="showProxyDialog = false">
            {{ $t('subviews.proxy.close') }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<script>
import { ref, computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'

export default {
  name: 'ProxyStatus',
  setup() {
    const { t } = useI18n()
    const proxyConfig = ref({
      http: null,
      https: null,
      detected: false
    })
    const connectionTest = ref(null)
    const showProxyDialog = ref(false)
    const isDetecting = ref(false)

    // 计算代理状态显示
    const proxyStatusText = computed(() => {
      if (connectionTest.value?.success) {
        return t('subviews.proxy.githubOk')
      } else if (connectionTest.value?.success === false) {
        return t('subviews.proxy.githubFail')
      } else {
        return t('subviews.proxy.githubChecking')
      }
    })

    const proxyChipColor = computed(() => {
      if (connectionTest.value?.success) {
        return 'success'
      } else if (connectionTest.value?.success === false) {
        return 'error'
      } else {
        return 'warning'
      }
    })

    const proxyChipIcon = computed(() => {
      return 'mdi-github'
    })

    // 获取代理配置
    const fetchProxyConfig = async () => {
      try {
        const result = await window.electron.getProxyConfig()
        if (result.success) {
          proxyConfig.value = result.config
        }
      } catch (error) {
        console.error('获取代理配置失败:', error)
      }
    }

    // 重新检测GitHub连接
    const reDetectProxy = async () => {
      isDetecting.value = true
      try {
        const result = await window.electron.reDetectProxy()
        if (result.success) {
          proxyConfig.value = result.config
          connectionTest.value = result.test
        }
      } catch (error) {
        console.error('重新检测GitHub连接失败:', error)
      } finally {
        isDetecting.value = false
      }
    }

    // 点击代理状态芯片时显示详情
    const showProxyDetails = () => {
      showProxyDialog.value = true
    }

    // 调试代理检测
    const debugProxy = async () => {
      try {
        const result = await window.electron.debugProxyDetection()
        if (result.success) {
          console.log('[Proxy] 调试信息:', result)
          alert(
            `调试信息已输出到控制台\n\n代理配置: ${JSON.stringify(result.config, null, 2)}\n\n连接测试: ${result.test.message}`
          )
        } else {
          alert(`调试失败: ${result.error}`)
        }
      } catch (error) {
        console.error('调试代理检测失败:', error)
        alert(`调试失败: ${error.message}`)
      }
    }

    // 根据代理URL识别代理工具
    const getProxyToolName = (proxyUrl) => {
      if (!proxyUrl) return '未知'

      const port = proxyUrl.match(/:(\d+)/)?.[1]
      if (!port) return '系统代理'

      const portNum = parseInt(port)

      const toolMap = {
        7890: 'Clash',
        7891: 'Clash',
        1080: 'V2Ray/Shadowsocks',
        10809: 'V2Ray',
        1081: 'Shadowsocks',
        6152: 'Surge',
        6153: 'Surge',
        9090: 'Quantumult X',
        9091: 'Quantumult X',
        8080: 'Proxifier',
        3128: 'Proxifier',
        8888: 'Charles/Fiddler',
        8889: 'Charles/Fiddler'
      }

      return toolMap[portNum] || '自定义代理'
    }

    // 根据代理工具返回颜色
    const getProxyToolColor = (proxyUrl) => {
      if (!proxyUrl) return 'grey'

      const toolName = getProxyToolName(proxyUrl)

      const colorMap = {
        Clash: 'purple',
        'V2Ray/Shadowsocks': 'blue',
        V2Ray: 'blue',
        Shadowsocks: 'blue',
        Surge: 'orange',
        'Quantumult X': 'green',
        Proxifier: 'red',
        'Charles/Fiddler': 'teal',
        系统代理: 'info',
        自定义代理: 'grey'
      }

      return colorMap[toolName] || 'grey'
    }

    onMounted(() => {
      fetchProxyConfig()
    })

    return {
      proxyConfig,
      connectionTest,
      showProxyDialog,
      isDetecting,
      proxyStatusText,
      proxyChipColor,
      proxyChipIcon,
      reDetectProxy,
      showProxyDetails,
      debugProxy,
      getProxyToolName,
      getProxyToolColor
    }
  }
}
</script>

<style scoped>
.proxy-status {
  display: inline-block;
}

.proxy-icon-btn {
  min-width: 32px !important;
  width: 32px !important;
  height: 32px !important;
  transition: all 0.2s ease;
}

.proxy-icon-btn:hover {
  transform: scale(1.1);
  background-color: rgba(var(--v-theme-primary), 0.1) !important;
}

.proxy-details {
  background-color: rgba(var(--v-theme-surface-variant), 0.1);
  padding: 16px;
  border-radius: 8px;
}

.no-proxy-info {
  background-color: rgba(var(--v-theme-info), 0.1);
  padding: 16px;
  border-radius: 8px;
}

.connection-test {
  background-color: rgba(var(--v-theme-surface-variant), 0.05);
  padding: 12px;
  border-radius: 6px;
}

.test-details {
  margin-top: 12px;
}

.test-details-list {
  max-height: 300px;
  overflow-y: auto;
}

.test-detail-item {
  padding: 8px 0;
  border-bottom: 1px solid rgba(0, 0, 0, 0.05);
}

.test-detail-item:last-child {
  border-bottom: none;
}

.test-detail-item .flex-grow-1 {
  min-width: 0;
}

.test-detail-item .text-body-2 {
  line-height: 1.2;
}

.test-detail-item .text-caption {
  line-height: 1.2;
  margin-top: 2px;
}
</style>
