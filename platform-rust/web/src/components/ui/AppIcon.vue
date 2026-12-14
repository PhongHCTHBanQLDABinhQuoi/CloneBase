<template>
  <NIcon :size="Number(size)" aria-hidden="true">
    <component :is="iconComp" :stroke-width="Number(strokeWidth)" />
  </NIcon>
</template>

<script setup>
import { computed } from 'vue';
import { NIcon } from 'naive-ui';
import {
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  Calendar,
  Check,
  ChevronRight,
  CircleAlert,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Flag,
  Folder,
  GitBranch,
  Inbox,
  LayoutGrid,
  List,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Newspaper,
  Package,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  SquareCheckBig,
  Sun,
  Target,
  Users,
  X,
  Zap
} from 'lucide-vue-next';

const props = defineProps({
  name: { type: String, required: true },
  size: { type: [Number, String], default: 18 },
  strokeWidth: { type: [Number, String], default: 1.9 }
});

const ICONS = {
  newspaper: Newspaper,
  tasks: SquareCheckBig,
  send: Send,
  file: FileText,
  calendar: Calendar,
  clock: Clock,
  users: Users,
  chart: BarChart3,
  box: Package,
  folder: Folder,
  pin: Pin,
  plus: Plus,
  check: Check,
  x: X,
  flag: Flag,
  building: Building2,
  list: List,
  refresh: RefreshCw,
  search: Search,
  bell: Bell,
  logout: LogOut,
  chevronRight: ChevronRight,
  alert: CircleAlert,
  inbox: Inbox,
  target: Target,
  book: BookOpen,
  workflow: GitBranch,
  zap: Zap,
  grid: LayoutGrid,
  comment: MessageSquare,
  sun: Sun,
  moon: Moon,
  menu: Menu,
  shield: ShieldCheck,
  eye: Eye,
  eyeOff: EyeOff,
  external: ExternalLink,
  sliders: SlidersHorizontal
};

const iconComp = computed(() => ICONS[props.name] || LayoutGrid);
</script>
