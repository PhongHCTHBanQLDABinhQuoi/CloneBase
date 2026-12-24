<template>
  <div class="rc-toolbar">
    <div class="rc-toolbar-main">
      <label class="rc-toolbar-label" for="rc-campaign-picker">Đợt tuyển dụng</label>
      <NSelect
        :value="rc.selectedId"
        :options="options"
        filterable
        placeholder="Chọn đợt tuyển dụng"
        class="rc-filter-sel-wide"
        :input-props="{ id: 'rc-campaign-picker' }"
        @update:value="(id) => rc.selectCampaign(id)"
      />
      <template v-if="rc.ctx && rc.ctx.id === rc.selectedId">
        <StatusChip :tone="CAMPAIGN_TONE[rc.ctx.status] || 'todo'">{{ rc.ctx.status_label || rc.labels.status[rc.ctx.status] }}</StatusChip>
        <BaseButton variant="ghost" size="sm" @click="rc.ui.campaignDrawer = true">
          <AppIcon name="eye" :size="15" />
          <span>Xem đợt</span>
        </BaseButton>
      </template>
    </div>
    <div class="rc-toolbar-actions">
      <slot />
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { NSelect } from 'naive-ui';
import AppIcon from '@/components/ui/AppIcon.vue';
import BaseButton from '@/components/ui/BaseButton.vue';
import StatusChip from '@/components/ui/StatusChip.vue';
import { CAMPAIGN_TONE } from './recruitShared';
import { useRecruit } from './useRecruit';

const rc = useRecruit();

const options = computed(() => rc.allCampaigns.map((c) => ({ value: c.id, label: `${c.code ? c.code + ' · ' : ''}${c.title}` })));
</script>
