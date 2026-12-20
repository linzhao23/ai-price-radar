/**
 * server.js —— 极简本地预览服务器（基于 Node.js 内置模块，零第三方依赖）
 *
 * 【进阶小知识：服务器到底在干什么？】
 * 当你在浏览器输入 http://localhost:8765 时，这个小脚本就在监听 8765 端口，
 * 根据浏览器请求的路径（如 /index.html、/style.css、/app.js），
 * 把硬盘上的对应文件读取出来返回给浏览器渲染。
 */
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = 8765;
const ROOT_DIR = __dirname;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

const server = http.createServer((req, res) => {
  const safeUrl = decodeURIComponent((req.url || "/").split("?")[0]);
  const relativePath = safeUrl === "/" ? "index.html" : safeUrl.replace(/^\/+/, "");
  const filePath = path.resolve(ROOT_DIR, relativePath);

  // 安全校验：确保只能访问当前项目目录下的文件
  if (!filePath.startsWith(ROOT_DIR)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("403 Forbidden");
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("404 Not Found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream"
    });
    res.end(content);
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`本地看板服务已启动: http://localhost:${PORT}`);
});
