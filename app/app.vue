<script setup lang="ts">
import { appTheme } from '~/theme';

const { ready, applying, apply } = useAppUpdate()
</script>

<template>
  <UApp :scroll-body="false">
    <UTheme :ui="appTheme">
      <NuxtLayout>
        <NuxtPage />
      </NuxtLayout>
      <UAlert
        v-if="ready"
        class="fixed inset-x-3 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 mx-auto w-auto max-w-md"
        title="SeniorityGuru update ready"
        description="Update to reload this window. Finish any import first."
        :actions="[
          { label: 'Update', loading: applying, onClick: apply },
          { label: 'Later', variant: 'outline', disabled: applying, onClick: () => ready = false },
        ]"
      />
    </UTheme>
  </UApp>
</template>
