<script lang="ts">
let { class: className = "" }: { class?: string } = $props();
</script>

<img src="/logo.png" alt="Joto" class={className}>
