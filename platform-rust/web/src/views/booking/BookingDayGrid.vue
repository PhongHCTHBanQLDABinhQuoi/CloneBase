<template>
  <div class="dg-wrap">
    <div class="dg">
      <div class="dg-row dg-head">
        <span class="dg-name">{{ KIND_LABELS[data.kind] }}</span>
        <div class="dg-track dg-hours">
          <span v-for="h in hours" :key="h">{{ String(h).padStart(2, '0') }}</span>
        </div>
      </div>
      <div v-for="r in data.resources" :key="r.id" class="dg-row">
        <span class="dg-name"><b>{{ r.name }}</b></span>
        <div class="dg-track">
          <button
            v-for="h in hours"
            :key="h"
            type="button"
            class="dg-free"
            :style="{ left: `${((h - FROM) / (TO - FROM)) * 100}%`, width: `${100 / (TO - FROM)}%` }"
            :disabled="day < data.today"
            :aria-label="`Đặt ${r.name} lúc ${h} giờ`"
            @click="$emit('create', r, h)"
          />
          <button
            v-for="x in itemsOf(r.id)"
            :key="`${x.source}-${x.id}`"
            type="button"
            :class="['dg-ev', x.status]"
            :style="pos(x)"
            :disabled="!x.link"
            :title="`${hm(x.start_at)}–${hm(x.end_at)} ${x.title}`"
            @click="$emit('open', x)"
          >{{ hm(x.start_at) }} {{ x.title }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { KIND_LABELS, hm } from './bookingShared';

const props = defineProps({ data: { type: Object, required: true }, day: { type: String, required: true } });
defineEmits(['open', 'create']);

const FROM = 6;
const TO = 20;
const hours = Array.from({ length: TO - FROM }, (_, i) => FROM + i);
const mins = (t) => Number(t.slice(11, 13)) * 60 + Number(t.slice(14, 16));
const itemsOf = (rid) => props.data.items.filter((x) => x.resource_id === rid
  && x.start_at < `${props.day} 24` && x.end_at > `${props.day} 00:00:00`);
function pos(x) {
  const a = x.start_at.slice(0, 10) < props.day ? FROM * 60 : Math.max(FROM * 60, Math.min(TO * 60 - 30, mins(x.start_at)));
  const b = x.end_at.slice(0, 10) > props.day ? TO * 60 : Math.min(TO * 60, Math.max(a + 30, mins(x.end_at)));
  const span = (TO - FROM) * 60;
  return { left: `${((a - FROM * 60) / span) * 100}%`, width: `${((b - a) / span) * 100}%` };
}
</script>

<style scoped>
.dg-wrap { overflow-x: auto; border: 1px solid var(--border); border-radius: var(--r-lg); background: var(--surface); }
.dg { min-width: 820px; font-size: 12.5px; }
.dg-row { display: flex; border-top: 1px solid var(--border); }
.dg-head { border-top: 0; color: var(--ink-faint); font-weight: 600; }
.dg-name { width: 150px; flex: none; padding: 8px; position: sticky; left: 0; background: var(--surface); z-index: 2; overflow: hidden; text-overflow: ellipsis; }
.dg-track { position: relative; flex: 1; min-height: 40px; }
.dg-hours { display: flex; min-height: 0; }
.dg-hours span { flex: 1; border-left: 1px solid var(--border); padding: 8px 3px; }
.dg-free { position: absolute; top: 0; bottom: 0; border: 0; border-left: 1px solid var(--border); background: transparent; cursor: pointer; }
.dg-free:disabled { cursor: default; background: var(--surface-2); }
.dg-free:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.dg-ev { position: absolute; top: 4px; bottom: 4px; z-index: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; text-align: left; padding: 0 4px; border-radius: var(--r-xs); border: 1px solid var(--border); background: var(--surface-3); color: var(--ink); cursor: pointer; }
.dg-ev:disabled { cursor: default; }
.dg-ev.pending { background: var(--warn-soft); border-color: var(--warn-border); }
.dg-ev.approved { background: var(--info-soft); border-color: var(--info-border); }
.dg-ev.completed { background: var(--ok-soft); border-color: var(--ok-border); }
.dg-ev.meeting { background: var(--accent-soft); border-color: var(--accent); }
</style>
