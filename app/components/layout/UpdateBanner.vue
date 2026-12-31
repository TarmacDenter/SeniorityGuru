<script setup lang="ts">
const { ready, applying, apply, later } = useAppUpdate()
</script>

<template>
  <!-- The status region stays mounted so screen readers announce the banner when it appears. -->
  <div role="status">
    <!-- On phones the fixed bottom bar owns the last 4rem, so the banner sits above it. -->
    <UAlert
      v-if="ready"
      color="neutral"
      variant="outline"
      class="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] sm:bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 mx-auto w-auto max-w-md"
      title="SeniorityGuru update ready"
      description="Update to reload this window. Finish any import first."
      :actions="[
        { label: 'Update', color: 'primary', loading: applying, onClick: apply },
        { label: 'Later', color: 'neutral', variant: 'outline', disabled: applying, onClick: later },
      ]"
    />
  </div>
</template>
