// npm run expedition:play。仅发布这一轮构建的内存快照，HTTP 路径不参与磁盘寻址。
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { buildCatalog } = require('./buildAssetCatalog');
const { build } = require('./buildContinuousGameplayPreview');

const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || 60973);
const mediaTypes = {
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
    '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg',
};

function preview() {
    require('./buildShaders');
    const { entry } = build(false);
    const file = path.resolve(__dirname, '..', entry);
    const start = '/' + entry.split(path.sep).join('/');
    const files = new Map([
        [start, { type: 'text/html; charset=utf-8', data: fs.readFileSync(file) }],
        [path.posix.join(path.posix.dirname(start), 'game-runtime.js'), {
            type: 'text/javascript; charset=utf-8', data: fs.readFileSync(path.join(path.dirname(file), 'game-runtime.js')),
        }],
    ]);
    const { manifest, contents } = buildCatalog();
    for (const asset of manifest.assets) {
        const type = mediaTypes[path.extname(asset.path).toLowerCase()];
        if (type && type.startsWith(asset.kind + '/')) {
            files.set('/' + asset.path, { type, data: contents.get(asset.objectKey) });
        }
    }
    return http.createServer((req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
        }
        const route = req.url.split('?')[0];
        if (route === '/') return res.writeHead(302, { Location: start }).end();
        const asset = files.get(route);
        if (!asset) return res.writeHead(404).end();

        let { data, type } = asset;
        res.setHeader('Content-Type', type);
        // iOS 播放音频时会先请求一小段字节，以探测媒体长度。
        if (type.startsWith('audio/')) {
            res.setHeader('Accept-Ranges', 'bytes');
            const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
            if (range && req.method === 'GET') {
                const from = Number(range[1]), to = Math.min(Number(range[2] || data.length - 1), data.length - 1);
                if (from > to) return res.writeHead(416, { 'Content-Range': 'bytes */' + data.length }).end();
                res.statusCode = 206;
                res.setHeader('Content-Range', 'bytes ' + from + '-' + to + '/' + data.length);
                data = data.subarray(from, to + 1);
            }
        }
        res.setHeader('Content-Length', data.length);
        res.end(req.method === 'HEAD' ? undefined : data);
    });
}

function announce({ address, port }) {
    const wildcard = address === '0.0.0.0' || address === '::';
    const local = wildcard || address === '::1' || address === '127.0.0.1';
    console.log('\n潜水试玩已启动，按 Ctrl+C 停止。');
    if (local) console.log(`本机  http://localhost:${port}/`);
    if (!local) console.log(`指定地址  http://${address.includes(':') ? '[' + address + ']' : address}:${port}/`);
    if (wildcard) {
        const addresses = new Set();
        for (const iface of Object.values(os.networkInterfaces()).flat()) {
            if (!iface.internal && iface.family === 'IPv4' && /^(?:10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(iface.address)) {
                addresses.add(iface.address);
            }
        }
        for (const ip of addresses) console.log(`同一局域网  http://${ip}:${port}/`);
        if (!addresses.size) console.log('未找到局域网 IPv4 地址，请检查 Wi-Fi 或网线。');
        console.log('请在可信网络内使用。各设备的存档独立，修改代码后重新运行命令。');
    }
}

module.exports = { preview };
if (require.main === module) {
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('请将 PORT 设为有效端口');
    const server = preview();
    server.on('error', err => {
        console.error(err.code === 'EADDRINUSE' ? `端口 ${port} 已占用，可用 PORT=60974 npm run expedition:play 指定其他端口。` : err.message);
        process.exitCode = 1;
    });
    server.listen(port, host, () => announce(server.address()));
}
