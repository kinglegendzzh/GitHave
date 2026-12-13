export const PAPERCLIP_MOTION_STYLE_MARKER = 'data-githave-paperclip-motion-fallback'

// Paperclip ships the shadcn motion class vocabulary without the utility layer
// that gives those classes behavior. Keep the compatibility surface scoped to
// the immutable, cross-origin Paperclip document instead of styling it from the
// GitHave renderer or mutating its component tree.
export const PAPERCLIP_MOTION_FALLBACK_CSS = String.raw`
@keyframes githave-paperclip-enter {
  from {
    opacity: var(--githave-paperclip-enter-opacity, 1);
    transform: translate3d(
        var(--githave-paperclip-enter-x, 0),
        var(--githave-paperclip-enter-y, 0),
        0
      )
      scale3d(
        var(--githave-paperclip-enter-scale, 1),
        var(--githave-paperclip-enter-scale, 1),
        1
      );
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0) scale3d(1, 1, 1);
  }
}

@keyframes githave-paperclip-exit {
  from {
    opacity: 1;
    transform: translate3d(0, 0, 0) scale3d(1, 1, 1);
  }
  to {
    opacity: var(--githave-paperclip-exit-opacity, 1);
    transform: translate3d(
        var(--githave-paperclip-exit-x, 0),
        var(--githave-paperclip-exit-y, 0),
        0
      )
      scale3d(
        var(--githave-paperclip-exit-scale, 1),
        var(--githave-paperclip-exit-scale, 1),
        1
      );
  }
}

@keyframes githave-paperclip-collapsible-open {
  from {
    opacity: 0;
    transform: translate3d(0, -0.25rem, 0);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

@keyframes githave-paperclip-collapsible-close {
  from {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
  to {
    opacity: 0;
    transform: translate3d(0, -0.25rem, 0);
  }
}

:is(
  [class~="animate-in"],
  [class~="data-[state=open]:animate-in"][data-state="open"]
) {
  --githave-paperclip-enter-opacity: 1;
  --githave-paperclip-enter-scale: 1;
  --githave-paperclip-enter-x: 0;
  --githave-paperclip-enter-y: 0;
  animation-name: githave-paperclip-enter;
  animation-duration: var(--motion-duration-enter, 160ms);
  animation-timing-function: var(--motion-ease-out, cubic-bezier(0.16, 1, 0.3, 1));
  animation-fill-mode: both;
}

:is(
  [class~="animate-out"],
  [class~="data-[state=closed]:animate-out"][data-state="closed"]
) {
  --githave-paperclip-exit-opacity: 1;
  --githave-paperclip-exit-scale: 1;
  --githave-paperclip-exit-x: 0;
  --githave-paperclip-exit-y: 0;
  animation-name: githave-paperclip-exit;
  animation-duration: var(--motion-duration-exit, 110ms);
  animation-timing-function: var(--motion-ease-in, cubic-bezier(0.4, 0, 1, 1));
  animation-fill-mode: both;
}

:is(
  [class~="fade-in"],
  [class~="fade-in-0"],
  [class~="data-[state=open]:fade-in-0"][data-state="open"],
  [class~="motion-safe:fade-in"]
) {
  --githave-paperclip-enter-opacity: 0;
}

:is(
  [class~="fade-out-0"],
  [class~="data-[state=closed]:fade-out-0"][data-state="closed"]
) {
  --githave-paperclip-exit-opacity: 0;
}

:is(
  [class~="zoom-in-95"],
  [class~="data-[state=open]:zoom-in-95"][data-state="open"]
) {
  --githave-paperclip-enter-scale: 0.95;
}

:is(
  [class~="zoom-out-95"],
  [class~="data-[state=closed]:zoom-out-95"][data-state="closed"]
) {
  --githave-paperclip-exit-scale: 0.95;
}

:is(
  [class~="zoom-in-[0.97]"],
  [class~="data-[state=open]:zoom-in-[0.97]"][data-state="open"]
) {
  --githave-paperclip-enter-scale: 0.97;
}

:is(
  [class~="zoom-out-[0.97]"],
  [class~="data-[state=closed]:zoom-out-[0.97]"][data-state="closed"]
) {
  --githave-paperclip-exit-scale: 0.97;
}

:is(
  [class~="slide-in-from-bottom-1"],
  [class~="slide-in-from-bottom-2"],
  [class~="motion-safe:slide-in-from-bottom-2"]
) {
  --githave-paperclip-enter-y: 0.5rem;
}

[class~="slide-in-from-bottom-1"] {
  --githave-paperclip-enter-y: 0.25rem;
}

:is(
  [class~="slide-in-from-top-[1%]"],
  [class~="data-[state=open]:slide-in-from-top-[1%]"][data-state="open"]
) {
  --githave-paperclip-enter-y: -1%;
}

:is(
  [class~="slide-out-to-top-[1%]"],
  [class~="data-[state=closed]:slide-out-to-top-[1%]"][data-state="closed"]
) {
  --githave-paperclip-exit-y: -1%;
}

[class~="data-[state=open]:slide-in-from-top"][data-state="open"] {
  --githave-paperclip-enter-y: -100%;
}

[class~="data-[state=open]:slide-in-from-bottom"][data-state="open"] {
  --githave-paperclip-enter-y: 100%;
}

[class~="data-[state=open]:slide-in-from-left"][data-state="open"] {
  --githave-paperclip-enter-x: -100%;
}

[class~="data-[state=open]:slide-in-from-right"][data-state="open"] {
  --githave-paperclip-enter-x: 100%;
}

[class~="data-[state=closed]:slide-out-to-top"][data-state="closed"] {
  --githave-paperclip-exit-y: -100%;
}

[class~="data-[state=closed]:slide-out-to-bottom"][data-state="closed"] {
  --githave-paperclip-exit-y: 100%;
}

[class~="data-[state=closed]:slide-out-to-left"][data-state="closed"] {
  --githave-paperclip-exit-x: -100%;
}

[class~="data-[state=closed]:slide-out-to-right"][data-state="closed"] {
  --githave-paperclip-exit-x: 100%;
}

[class~="data-[side=bottom]:slide-in-from-top-2"][data-side="bottom"] {
  --githave-paperclip-enter-y: -0.5rem;
}

[class~="data-[side=top]:slide-in-from-bottom-2"][data-side="top"] {
  --githave-paperclip-enter-y: 0.5rem;
}

[class~="data-[side=left]:slide-in-from-right-2"][data-side="left"] {
  --githave-paperclip-enter-x: 0.5rem;
}

[class~="data-[side=right]:slide-in-from-left-2"][data-side="right"] {
  --githave-paperclip-enter-x: -0.5rem;
}

[data-slot="collapsible-content"]:not([data-decision-disclosure])[data-state="open"] {
  animation: githave-paperclip-collapsible-open var(--motion-duration-fast, 160ms)
    var(--motion-ease-out, cubic-bezier(0.16, 1, 0.3, 1)) both;
  transform-origin: top;
}

[data-slot="collapsible-content"]:not([data-decision-disclosure])[data-state="closed"] {
  animation: githave-paperclip-collapsible-close var(--motion-duration-fast, 160ms)
    var(--motion-ease-in, cubic-bezier(0.4, 0, 1, 1)) both;
  transform-origin: top;
}

@media (prefers-reduced-motion: no-preference) {
  [class~="motion-safe:animate-in"] {
    --githave-paperclip-enter-opacity: 1;
    --githave-paperclip-enter-scale: 1;
    --githave-paperclip-enter-x: 0;
    --githave-paperclip-enter-y: 0;
    animation-name: githave-paperclip-enter;
    animation-duration: var(--motion-duration-enter, 160ms);
    animation-timing-function: var(--motion-ease-out, cubic-bezier(0.16, 1, 0.3, 1));
    animation-fill-mode: both;
  }
}

@media (prefers-reduced-motion: reduce) {
  :is(
    [class~="animate-in"],
    [class~="animate-out"],
    [class~="data-[state=open]:animate-in"][data-state="open"],
    [class~="data-[state=closed]:animate-out"][data-state="closed"],
    [class~="motion-safe:animate-in"],
    [data-slot="collapsible-content"]:not([data-decision-disclosure])
  ) {
    animation: none !important;
  }
}
`
