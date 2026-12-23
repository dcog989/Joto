<script lang="ts">
let { class: className = "" }: { class?: string } = $props();
</script>

<img src="/logo.svg" alt="Joto" class={className}>
