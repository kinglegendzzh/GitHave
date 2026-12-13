<template>
  <div class="workspace-art" aria-hidden="true">
    <svg
      viewBox="0 0 580 440"
      fill="none"
      stroke="#142858"
      stroke-width="2.4"
      stroke-linejoin="round"
      stroke-linecap="round"
    >
      <defs>
        <pattern :id="pattern" width="9" height="9" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="#4261a5" opacity=".4" stroke="none" />
        </pattern>
      </defs>
      <circle cx="289" cy="220" r="202" :fill="'url(#' + pattern + ')'" stroke="none" />
      <g stroke="#5579b2" stroke-width="1" opacity=".7">
        <ellipse
          cx="291"
          cy="220"
          rx="268"
          ry="163"
          transform="rotate(-28 291 220)"
          stroke-dasharray="5 5"
        />
        <ellipse cx="289" cy="217" rx="234" ry="179" transform="rotate(31 289 217)" />
      </g>
      <g
        v-for="(color, i) in ['#ff885b', '#8cd8c1', '#d3c8fb']"
        :key="color"
        :transform="'translate(0 ' + (140 - i * 70) + ')'"
      >
        <path fill="#142858" d="M90 151L265 252 481 148v15L265 271 90 169Z" />
        <path d="M90 151L265 252 481 148 306 49Z" :fill="color" />
        <path d="M90 151v11l175 100v-10Z" fill="#fff8df" />
      </g>
      <g transform="matrix(.96,-.46,.87,.5,90,151)">
        <rect x="15" y="15" width="195" height="171" rx="6" fill="#fffaf0" />
        <path d="M16 48H210" />
        <circle
          v-for="(color, i) in ['#2451c6', '#fa8146', '#94d3b3']"
          :key="color"
          :cx="28 + i * 13"
          cy="31"
          r="3.4"
          :fill="color"
        />
        <path
          v-for="(length, j) in [65, 43, 49, 58, 40, 52, 33]"
          :key="length"
          :d="'M' + (j % 3 ? 44 : 28) + ' ' + (64 + j * 18) + 'h' + length"
          :stroke="j % 2 ? '#2451c6' : '#142858'"
          stroke-width="5"
        />
      </g>
      <path d="M314 66l87 46v96l-87-47Z" fill="#2451c6" />
      <path d="M314 66l12-7 88 47v96l-13 6v-96Z" fill="#142858" />
      <path d="M327 100l59 31m-59-14l38 20" stroke="white" stroke-width="5" />
      <path d="M59 106v119h72v52h48M482 113v101h51v86H412v-39M215 349v35h-83" stroke="#2451c6" />
      <circle
        v-for="[x, y] in [
          [59, 106],
          [131, 225],
          [179, 277],
          [482, 113],
          [482, 214],
          [533, 300],
          [412, 261],
          [215, 349]
        ]"
        :key="x + '-' + y"
        :cx="x"
        :cy="y"
        r="6"
        fill="#fff9eb"
      />
      <g fill="#142858">
        <rect x="26" y="134" width="91" height="32" rx="5" />
        <rect x="22" y="130" width="91" height="32" rx="5" fill="#fff9eb" />
        <rect x="397" y="278" width="95" height="32" rx="5" />
        <rect x="393" y="274" width="95" height="32" rx="5" fill="#ffe494" />
        <text
          x="68"
          y="151"
          text-anchor="middle"
          font-family="monospace"
          font-size="15"
          stroke="none"
        >
          git()
        </text>
        <text
          x="440"
          y="295"
          text-anchor="middle"
          font-family="monospace"
          font-size="15"
          stroke="none"
        >
          index
        </text>
        <path
          d="M39 280q1 17 17 18-16 1-17 18-1-17-18-18 17-1 18-18Z"
          fill="#2451c6"
          stroke="none"
        />
        <path
          d="M507 35q2 24 26 26-24 2-26 26-2-24-26-26 24-2 26-26Z"
          fill="#ff794b"
          stroke="none"
        />
        <path d="M145 43q1 16 17 17-16 1-17 17-1-16-17-17 16-1 17-17Z" />
      </g>
    </svg>
    <div class="puppy" :class="pose">
      <slot>
        <ProjectScout
          :pose="pose === 'welcome' ? 'guide' : pose === 'ready' ? 'dispatch' : 'code'"
        />
      </slot>
      <svg v-if="pose === 'welcome'" class="accessory" viewBox="0 0 64 64">
        <path
          d="M14 59V6l36 12-36 12"
          stroke="#142858"
          stroke-width="4"
          fill="#ff885b"
          stroke-linejoin="round"
        />
      </svg>
      <svg v-else-if="pose === 'ready'" class="accessory" viewBox="0 0 64 64">
        <circle cx="32" cy="32" r="27" stroke="#142858" stroke-width="3" fill="#8cd8c1" />
        <path d="m18 32 10 10 18-21" stroke="#142858" stroke-width="5" fill="none" />
      </svg>
      <svg v-else class="accessory" viewBox="0 0 64 64">
        <path d="M40 40l20 20" stroke="#142858" stroke-width="9" stroke-linecap="round" />
        <circle cx="25" cy="25" r="21" stroke="#142858" stroke-width="4" fill="#d9efffc9" />
        <path d="M12 24q1-10 12-12" stroke="white" stroke-width="4" fill="none" />
      </svg>
    </div>
  </div>
</template>

<script setup>
import { useId } from 'vue'
import ProjectScout from '../components/ProjectScout.vue'

defineProps({ pose: { type: String, default: 'read' } })
const pattern = 'workspace-' + useId()
</script>

<style scoped>
.workspace-art {
  position: relative;
  aspect-ratio: 580/440;
}
.workspace-art > svg {
  display: block;
  width: 100%;
}
.puppy {
  position: absolute;
  left: 37%;
  top: 11%;
  width: 22%;
  aspect-ratio: 1;
  background: #fff9e9;
  border: 2px solid #142858;
  border-radius: 10%;
  box-shadow: 3px 4px #142858;
  padding: 1.2%;
  transform: rotate(-3deg);
}
.puppy img,
.puppy :deep(img) {
  display: block;
  width: 100%;
  mix-blend-mode: multiply;
}
.accessory {
  position: absolute;
  width: 42%;
  bottom: 4%;
  right: -16%;
}
.welcome {
  transform: rotate(-9deg);
}
.welcome .accessory {
  right: -38%;
  top: -15%;
}
.ready {
  transform: rotate(6deg);
}
</style>
