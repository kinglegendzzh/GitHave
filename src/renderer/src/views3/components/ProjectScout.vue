<template>
  <svg
    class="scout"
    aria-hidden="true"
    focusable="false"
    viewBox="0 0 130 130"
    fill="#fffaf0"
    stroke="#142858"
    stroke-width="4.3"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    <path d="M30 37Q4 75 19 79Q33 84 37 56M93 37Q119 75 107 79Q98 84 91 59" />
    <path d="M30 48Q29 23 63 23Q98 23 97 53L99 74Q98 94 64 94Q27 94 28 72Z" />
    <g class="eyes" fill="#142858">
      <ellipse cx="48" cy="59" rx="2.5" ry="3.4" />
      <ellipse cx="79" cy="59" rx="2.5" ry="3.4" />
    </g>
    <path d="M57 69Q63 65 70 69Q64 80 57 69" fill="#142858" />
    <path d="M63 74Q59 83 52 79M63 74Q67 83 74 79" fill="none" stroke-width="3.5" />
    <path d="M38 91Q65 102 90 90L76 116Q72 123 66 119Z" fill="#ff8550" />
    <path d="M42 87L47 97L27 106L31 94L24 87Z" fill="#ff8550" />
    <g v-if="pose === 'dispatch'">
      <path d="M25 54C21 2 104 2 101 54" fill="none" stroke-width="6" />
      <rect x="16" y="47" width="16" height="31" rx="7" fill="#9fb7ff" />
      <rect x="95" y="47" width="16" height="31" rx="7" fill="#9fb7ff" />
      <path d="M105 77Q104 87 80 86" fill="none" />
    </g>
    <g v-else-if="pose === 'compare'">
      <path d="M26 55L36 57M60 58Q64 54 67 58M92 57L101 55" fill="none" />
      <circle cx="48" cy="58" r="13" fill="#6ae2bf" fill-opacity=".42" />
      <circle cx="80" cy="58" r="13" fill="#96b1ff" fill-opacity=".48" />
      <path d="M39 55Q40 51 44 50M71 55Q72 51 76 50" fill="none" stroke="white" stroke-width="3" />
      <path d="M43 26Q63 9 86 26L82 29Q62 23 43 30Z" fill="#ffbd69" />
    </g>
    <g v-else-if="pose === 'guide'">
      <path d="M29 40Q28 11 61 11Q93 10 97 40Z" fill="#2451c6" />
      <path d="M44 40Q77 28 108 39L84 45Z" fill="#8adfc6" />
      <path d="M59 20V29M54 24H64" stroke="#fffaf0" stroke-width="3" />
    </g>
    <g v-else-if="pose === 'code'" fill="#b9f5e3">
      <path d="M24 56H104" stroke-width="6" />
      <rect x="31" y="48" width="29" height="22" rx="6" />
      <rect x="67" y="48" width="29" height="22" rx="6" />
      <path d="M49 54L42 59L49 64M78 54L85 59L78 64" fill="none" stroke-width="3" />
    </g>
    <path
      v-else
      class="sprout"
      d="M63 24Q55 8 39 9Q38 24 63 24Q90 24 89 7Q74 5 63 24"
      fill="#76d4ac"
    />
  </svg>
</template>
<script setup>
defineProps({ pose: { type: String, default: 'memory' } })
</script>
<style scoped>
.scout {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  flex: none;
}
.sprout {
  transform-origin: 63px 24px;
}
.eyes {
  transform-origin: 63px 59px;
}
@media (prefers-reduced-motion: no-preference) {
  .scout {
    animation: arrive 0.42s cubic-bezier(0.22, 0.8, 0.24, 1.25) both;
  }
  .eyes {
    animation: blink 5.4s ease-in-out 2;
  }
  .scout:hover .sprout,
  .scout:focus-within .sprout {
    animation: sway 0.55s ease-in-out;
  }
}
@keyframes arrive {
  from {
    opacity: 0;
    transform: translateY(5px) rotate(-7deg);
  }
  to {
    opacity: 1;
    transform: translateY(0) rotate(0deg);
  }
}
@keyframes blink {
  0%,
  46%,
  51%,
  100% {
    transform: scaleY(1);
  }
  49% {
    transform: scaleY(0.1);
  }
}
@keyframes sway {
  25% {
    transform: rotate(-18deg);
  }
  65% {
    transform: rotate(12deg);
  }
}
</style>
