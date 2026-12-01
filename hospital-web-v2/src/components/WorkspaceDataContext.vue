<template>
  <section class="workspace-data-context" :class="`workspace-data-context--${state}`" :aria-label="ariaLabel || title">
    <div>
      <span class="eyebrow">{{ eyebrow }}</span>
      <strong>{{ title }}</strong>
      <small>{{ detail }}</small>
    </div>
    <span class="workspace-data-status">
      <i></i>{{ statusText }}
    </span>
  </section>
</template>

<script setup>
defineProps({
  eyebrow: { type: String, default: '数据上下文 · Workspace data' },
  title: { type: String, required: true },
  detail: { type: String, required: true },
  statusText: { type: String, required: true },
  state: { type: String, default: 'ready' },
  ariaLabel: { type: String, default: '' }
})
</script>
