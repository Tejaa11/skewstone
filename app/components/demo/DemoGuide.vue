<script setup lang="ts">
// A short "things to try" card for visitors on the public demo. Hidden outside demo mode and once dismissed.
const { status, load } = useDemoStatus()
const dismissed = ref(true)
const KEY = 'sb-demo-guide-dismissed'

onMounted(async () => {
  await load()
  dismissed.value = localStorage.getItem(KEY) === '1'
})

function dismiss() {
  dismissed.value = true
  localStorage.setItem(KEY, '1')
}
</script>

<template>
  <section v-if="status?.demo && !dismissed" data-testid="demo-guide" class="mb-6 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-100" aria-labelledby="demo-guide-title">
    <div class="flex items-start justify-between gap-4">
      <h2 id="demo-guide-title" class="m-0 text-base font-semibold">Things to try in this demo</h2>
      <button type="button" class="rounded px-2 py-1 text-sm font-medium hover:bg-blue-100 dark:hover:bg-blue-900" @click="dismiss">Hide</button>
    </div>
    <ol class="mt-2 mb-0 list-decimal space-y-1 pl-5">
      <li>Open <strong>Fresh food for Riverside</strong> and change the headline or a photo.</li>
      <li>Press <strong>Publish</strong>, then <strong>View live site</strong> to see your change on the public pantry site.</li>
      <li>Change a colour or the heading font in <NuxtLink to="/brand">Brand and Design</NuxtLink>, or the footer in <NuxtLink to="/site-parts">Site parts</NuxtLink>.</li>
      <li>Look through <NuxtLink to="/approvals">Publish history</NuxtLink> to roll a page back.</li>
    </ol>
    <p class="mt-3 mb-0 text-blue-900 dark:text-blue-200">
      This copy is yours alone. It resets after two hours without use, or when you press <strong>Reset demo</strong>.
      Mail settings, user changes, backups, webhooks, the AI assistant and plugin installs are turned off here.
    </p>
  </section>
</template>
