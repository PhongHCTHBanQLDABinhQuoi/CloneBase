import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [vue()],
  base: '/ui/',
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    }
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        // Mặc định trỏ BẢN MẪU (dữ liệu giả, cổng 8180 — `node platform-rust/scripts/ban-mau.mjs`).
        // KHÔNG trỏ 8080 (hệ thống thật) khi phát triển giao diện. Đổi bằng biến VITE_API_TARGET nếu cần.
        target: process.env.VITE_API_TARGET || 'http://127.0.0.1:8180',
        changeOrigin: true
      },
      // Xem trước PDF khi ký số nạp `/vendor/pdfjs/...` do máy chủ phát (không nằm trong `public/` của Vite).
      // Khi `npm run dev` phải qua proxy cùng đích với `/api`, nếu không bản xem trước hỏng.
      '/vendor': {
        target: process.env.VITE_API_TARGET || 'http://127.0.0.1:8180',
        changeOrigin: true
      }
    }
  },
  build: {
    outDir: 'dist',
    // Không dùng tên mặc định 'assets': trùng route /ui/assets (phân hệ Tài sản), tải lại trang sẽ rơi ra ngoài /ui.
    assetsDir: 'static',
    emptyOutDir: true,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/lucide-vue-next')) return 'lucide-icons';
          if (id.includes('node_modules/vue/') || id.includes('node_modules/@vue/') || id.includes('node_modules/vue-router') || id.includes('node_modules/pinia')) {
            return 'vue-vendor';
          }
          // Da thu dua toan bo naive-ui vao 1 chunk "naive-vendor": index giam 440->76KB nhung TANG
          // tai lan dau (~+110KB gzip) vi gom mac dinh ca phan naive-ui dang lazy theo tung tuyen thanh
          // eager. Giu nguyen cach tach hien tai (tuyen dung import() + vue-vendor + lucide) la toi uu hon.
          return undefined;
        }
      }
    }
  }
});
