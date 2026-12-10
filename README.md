# DevKit · 开发者工具箱

一个**可安装、离线可用**的开发者工具箱 PWA，部署在 GitHub Pages（`agiwork.top`）。

纯前端、零依赖、无构建步骤：原生 HTML + CSS + JavaScript + Service Worker。

## 工具列表

| 工具 | 说明 |
|---|---|
| JSON 格式化 | 美化 / 压缩 / 校验 / 键名排序 / 转义 |
| Base64 编解码 | UTF-8 安全，支持 URL-safe |
| URL 编解码 | URI 转义 + query 参数解析 |
| 时间戳转换 | 秒 / 毫秒与日期互转 |
| UUID 生成 | v4 批量生成 |
| 哈希计算 | SHA-1 / 256 / 384 / 512（Web Crypto） |
| 颜色转换 | HEX / RGB / HSL + 对比度 |
| 正则测试 | 实时匹配高亮 + 捕获组 |
| 文本工具 | 统计 / 大小写 / 排序去重 |
| JWT 解析 | Header / Payload / 过期检查 |
| 进制转换 | 2 ~ 36 进制（BigInt 大整数） |

## 目录结构

```
index.html              # 工具箱首页（应用外壳）
app.css                 # 全部样式（深/浅色主题，响应式）
app.js                  # 工具注册表 + 各工具实现 + PWA 注册
manifest.webmanifest    # PWA 清单（可安装、快捷方式）
sw.js                   # Service Worker（离线缓存）
icons/                  # 图标（由 scripts/gen_icons.py 生成）
writer/index.html       # 墨境 · 沉浸式写作（原首页）
scripts/gen_icons.py    # 图标生成脚本（需 Pillow）
```

## PWA 机制

- **可安装**：`manifest.webmanifest` + PNG 图标（含 maskable），`display: standalone`
- **离线**：`sw.js` 预缓存应用外壳；导航请求 network-first，静态资源 stale-while-revalidate
- **更新**：SW 不自动 `skipWaiting`，检测到新版本时页面弹出「立即更新」提示
- **主题色**：随深/浅色主题动态改写 `<meta name="theme-color">`

## 本地预览

```bash
python3 -m http.server 8777
# 打开 http://localhost:8777/
```

> Service Worker 只在 `https://` 或 `localhost` 下生效。

## 修改后要做的事

改了 `app.css` / `app.js` / `index.html` 后，把 `sw.js` 顶部的 `VERSION` 加一，
否则部分用户可能继续使用旧缓存：

```js
const VERSION = 'v2';
```

重新生成图标：

```bash
python3 scripts/gen_icons.py
```

## 数据与隐私

所有输入草稿、主题偏好都只存在 `localStorage`（键前缀 `devkit.`），不上传任何服务器。
「关于与设置」里可以一键清除这些数据。
