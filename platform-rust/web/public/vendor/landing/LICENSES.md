# Thu vien ben thu ba tu luu tru cho trang chu (landing.html)

Cac tep duoi day duoc tai ve tu cdn.jsdelivr.net va phuc vu tai cho de trang chu khong con
phu thuoc CDN ngoai (mang noi bo tach biet van chay duoc, khong lo dau vet goi ra ngoai).
Phuc vu qua ServeDir cua `/ui` (Vite sao chep `public/` vao `dist/`), nen trang chu `/` goi
`/ui/vendor/landing/...` (cung nguon).

| Thu vien | Phien ban | Giay phep | Nguon |
|---|---|---|---|
| GSAP (core) | 3.12.5 | GreenSock Standard "No Charge" License (xem ghi chu) | https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js |
| GSAP ScrollTrigger | 3.12.5 | GreenSock Standard "No Charge" License (xem ghi chu) | https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/ScrollTrigger.min.js |
| Lenis (@studio-freight/lenis) | 1.0.42 | MIT | https://cdn.jsdelivr.net/npm/@studio-freight/lenis@1.0.42/dist/lenis.min.js |
| three.js (+ addons postprocessing/shaders) | 0.160.0 | MIT | https://cdn.jsdelivr.net/npm/three@0.160.0/ |

## Ghi chu giay phep GSAP
GSAP 3.12.5 (core va ScrollTrigger) phat hanh theo "GreenSock Standard License" (mien phi cho
phan lon muc dich su dung, KHONG phai giay phep nguon mo). Dieu khoan: https://gsap.com/standard-license
HCTH can xac nhan muc dich su dung dung pham vi giay phep mien phi. Giu nguyen phan @license
trong gsap.min.js / ScrollTrigger.min.js.

## MIT License — three.js
Copyright (c) 2010-2023 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

## MIT License — Lenis
Copyright (c) studio-freight. MIT. https://github.com/darkroomengineering/lenis
