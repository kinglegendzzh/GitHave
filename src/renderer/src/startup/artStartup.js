import { createMotionController } from './createMotionController.js'

export const STARTUP_VARIANTS = Object.freeze(['A', 'B', 'C'])

export function normalizeStartupVariant(value) {
  return STARTUP_VARIANTS.includes(value) ? value : null
}

function repositorySealTimeline(scene, anime, eases) {
  const { createTimeline, stagger } = anime
  const hero = scene.querySelector('.startup-brand-emblem')
  const plane = scene.querySelector('.repository-plane')
  const impact = scene.querySelector('.repository-impact')
  const particles = scene.querySelectorAll('.repository-particles circle')

  return createTimeline({ loop: false })
    .add(hero, { opacity: [1, 1], duration: 480, ease: eases.land }, 0)
    .add(hero, { translateY: -14, rotate: -5, duration: 240, ease: eases.charge }, 480)
    .add(
      hero,
      {
        translateY: 6,
        rotate: 1,
        scaleX: 1.07,
        scaleY: 0.92,
        duration: 240,
        ease: eases.charge
      },
      720
    )
    .add(plane, { translateY: 7, rotate: 1.2, duration: 120, ease: eases.land }, 900)
    .add(
      impact,
      { opacity: [0, 0.92, 0], scale: [0.35, 2.05], duration: 520, ease: eases.land },
      900
    )
    .add(
      particles,
      {
        opacity: [0, 1, 0],
        scale: [0.25, 1.65],
        duration: 480,
        delay: stagger(60),
        ease: eases.land
      },
      930
    )
    .add(
      hero,
      {
        translateY: -8,
        rotate: -2.2,
        scaleX: 0.98,
        scaleY: 1.03,
        duration: 160,
        ease: eases.land
      },
      960
    )
    .add(plane, { translateY: -2, rotate: -0.4, duration: 160, ease: eases.land }, 1020)
    .add(
      hero,
      { translateY: 4, rotate: -0.5, scaleX: 1, scaleY: 1, duration: 160, ease: eases.land },
      1120
    )
    .add(plane, { translateY: 0, rotate: 0, duration: 180, ease: eases.land }, 1180)
    .add(hero, { translateY: 0, rotate: -1.5, duration: 180, ease: eases.land }, 1280)
    .add(hero, { opacity: [1, 1], duration: 2640, ease: eases.land }, 1460)
}

function moduleFlipTimeline(scene, anime, eases) {
  const { createTimeline } = anime
  const hero = scene.querySelector('.startup-brand-emblem')
  const back = scene.querySelector('.module-card--back')
  const front = scene.querySelector('.module-card--front')
  const glint = scene.querySelector('.module-glint')

  return createTimeline({ loop: false })
    .add(hero, { opacity: [1, 1], duration: 480, ease: eases.land }, 0)
    .add(back, { translateX: -38, rotate: -17, duration: 240, ease: eases.charge }, 480)
    .add(front, { translateX: 38, rotate: 16, duration: 240, ease: eases.charge }, 540)
    .add(hero, { translateX: -6, rotate: -7, rotateY: -16, duration: 240, ease: eases.charge }, 600)
    .add(back, { translateX: 0, rotate: -8, duration: 360, ease: eases.land }, 720)
    .add(front, { translateX: 0, rotate: 7, duration: 360, ease: eases.land }, 780)
    .add(hero, { translateX: 5, rotate: 2.5, rotateY: 26, duration: 360, ease: eases.land }, 720)
    .add(
      glint,
      { translateX: [0, 220], opacity: [0, 0.64, 0], duration: 480, ease: eases.land },
      850
    )
    .add(hero, { translateX: -2, rotate: -2.8, rotateY: -7, duration: 180, ease: eases.land }, 1080)
    .add(hero, { translateX: 0, rotate: -2, rotateY: 0, duration: 180, ease: eases.land }, 1260)
    .add(hero, { opacity: [1, 1], duration: 3060, ease: eases.land }, 1440)
}

function commandPressTimeline(scene, anime, eases) {
  const { createTimeline, stagger } = anime
  const hero = scene.querySelector('.startup-brand-emblem')
  const key = scene.querySelector('.command-key')
  const signal = scene.querySelector('.command-signal')
  const particles = scene.querySelectorAll('.command-particles i')

  return createTimeline({ loop: false })
    .add(hero, { opacity: [1, 1], duration: 480, ease: eases.land }, 0)
    .add(hero, { translateY: -8, rotate: -4, duration: 240, ease: eases.charge }, 480)
    .add(
      hero,
      {
        translateY: 18,
        rotate: 1.5,
        scaleX: 1.06,
        scaleY: 0.91,
        duration: 240,
        ease: eases.charge
      },
      720
    )
    .add(key, { translateY: 9, scaleY: 0.94, duration: 160, ease: eases.land }, 900)
    .add(signal, { opacity: [0, 0.9, 0], scale: [0.3, 4.6], duration: 620, ease: eases.land }, 990)
    .add(
      particles,
      {
        opacity: [0, 0.9, 0],
        scale: [0.2, 1.6],
        duration: 480,
        delay: stagger(60),
        ease: eases.land
      },
      1030
    )
    .add(
      hero,
      {
        translateY: -7,
        rotate: -1.8,
        scaleX: 0.98,
        scaleY: 1.03,
        duration: 170,
        ease: eases.land
      },
      960
    )
    .add(key, { translateY: -2, scaleY: 1, duration: 180, ease: eases.land }, 1060)
    .add(
      hero,
      { translateY: 3, rotate: 0.5, scaleX: 1, scaleY: 1, duration: 160, ease: eases.land },
      1130
    )
    .add(key, { translateY: 0, duration: 160, ease: eases.land }, 1240)
    .add(hero, { translateY: 0, rotate: 1, duration: 180, ease: eases.land }, 1290)
    .add(hero, { opacity: [1, 1], duration: 2630, ease: eases.land }, 1470)
}

function createVariantAnimation(root, variant, anime) {
  const { cubicBezier } = anime
  const eases = Object.freeze({
    land: cubicBezier(0.16, 1, 0.3, 1),
    charge: cubicBezier(0.55, 0, 1, 0.45)
  })

  if (variant === 'A') {
    return [
      repositorySealTimeline(root.querySelector('.startup-scene--repository-seal'), anime, eases)
    ]
  }
  if (variant === 'B') {
    return [moduleFlipTimeline(root.querySelector('.startup-scene--module-flip'), anime, eases)]
  }
  return [commandPressTimeline(root.querySelector('.startup-scene--command-press'), anime, eases)]
}

export function createStartupMotion(root, variantInput) {
  const variant = normalizeStartupVariant(variantInput) ?? 'A'
  root.dataset.variant = variant

  const controller = createMotionController({
    showStatic() {
      root.dataset.motion = 'static'
    },
    async create() {
      const anime = await import('animejs')
      const owners = createVariantAnimation(root, variant, anime)
      root.dataset.motion = 'ready'

      return {
        pause() {
          owners.forEach((owner) => owner.pause())
        },
        resume() {
          owners.forEach((owner) => owner.resume())
        },
        complete() {
          owners.forEach((owner) => owner.complete())
          root.dataset.motion = 'static'
        },
        revert() {
          owners.forEach((owner) => owner.revert())
        }
      }
    }
  })

  controller.start().catch(() => {
    root.dataset.motion = 'static'
  })

  return Object.freeze({
    setStage(stage) {
      root.dataset.stage = stage
      if (stage === 'failed') controller.finish()
    },
    dispose() {
      controller.dispose()
    }
  })
}
