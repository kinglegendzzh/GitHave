<template>
  <v-container
    style="height: 50vh; display: flex; flex-direction: column; justify-content: center; align-items: center;">
    <div v-if="initialLoad">
      <v-row align="center">
        <!-- 显示占位符图像 -->
        <img :src="placeholderImage" alt="Chart Placeholder" draggable="false"
             style="width: 200px; height: auto; display: block; margin-bottom: 20px; user-select: none; pointer-events: none;" />
      </v-row>
      <v-row align="center">
        <!-- 仿 iOS 大开关 -->
        <v-switch
          v-model="isSwitched"
          class="mt-5"
          :label="$t('pages.msgSender.switchLabel')"
          style="transform: scale(2);"
          @change="handleSwitchChange"
          :color="isSwitched ? 'green' : 'grey'"
          :thumb-color="isSwitched ? 'white' : 'grey'"
        >
          <template v-slot:thumb>
            <!-- 自定义开关的图标，替换默认的滑块 -->
            <v-icon :color="isSwitched ? 'white' : 'grey'">mdi-power</v-icon>
          </template>
        </v-switch>
      </v-row>
      <v-row align="center" style="margin-top: 20px;">
        <!-- 状态描述 -->
        <p v-if="botHealthState" class="mb-0 mr-4">
          {{ $t('pages.msgSender.currentState', { state: botHealthState }) }}
        </p>
      </v-row>
      <v-row align="center" style="margin-top: 20px;">
        <v-btn text variant="elevated" style="margin-left: -80px; width: 400px" @click="jump">
          <v-icon>mdi-send</v-icon>
          {{ $t('pages.msgSender.configureHint') }}
        </v-btn>
      </v-row>
    </div>
  </v-container>
</template>

<script>
import SVG from '../assets/sender.svg';
import router from "../router";

export default {
  name: 'MsgSender',
  data() {
    return {
      initialLoad: true,   // 初次加载标识
      placeholderImage: SVG,  // 外部矢量图路径
      isSwitched: false,  // 开关状态，初始为关闭
      botHealthState: '',  // 当前 Bot 状态描述
    }
  },
  async mounted() {
    try {
      // 调用 check-bot-health 获取 Bot 的健康状态
      const result = await window.electron.checkBotHealth();
      if (result.state === '已启动') {
        this.isSwitched = true;
        this.botHealthState = this.$t('pages.msgSender.states.running');
      } else if (result.state === '已关闭') {
        this.isSwitched = false;
        this.botHealthState = this.$t('pages.msgSender.states.stopped');
      } else {
        this.botHealthState = this.$t('pages.msgSender.states.checking');
      }
    } catch (error) {
      this.botHealthState = this.$t('pages.msgSender.states.unavailable');
      console.error('检查 Bot 健康状态失败:', error);
    }
  },
  methods: {
    jump() {
      router.push({
        name: 'agent'
      })
    },
    async handleSwitchChange() {
      // 触发开关状态变化时，调用相应的 IPC 方法
      const stopped = this.$t('pages.msgSender.states.stopped');
      const running = this.$t('pages.msgSender.states.running');
      if (this.isSwitched) {
        if (this.botHealthState === stopped) {
          const sysConfigResp = await window.electron.sysConfig();
          console.log('configPath:', sysConfigResp.configPath);
          window.electron.startBot(sysConfigResp.configPath);  // 启动 Bot
          this.botHealthState = this.$t('pages.msgSender.states.starting');
          setTimeout(() => {
            this.botHealthState = this.$t('pages.msgSender.states.running');
          }, 1000);
        }
      } else {
        if (this.botHealthState === running) {
          window.electron.stopBot();  // 停止 Bot
          this.botHealthState = this.$t('pages.msgSender.states.stoppingState');
          setTimeout(() => {
            this.botHealthState = this.$t('pages.msgSender.states.stopped');
          }, 1000);
        }
      }
    }
  }
}
</script>

<style scoped>
/* 根据需要调整样式 */
</style>
