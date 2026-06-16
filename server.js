const http = require('http');
const net = require('net');
const url = require('url');

const PORT = process.env.PORT || 8080;
const AUTH_PASSWORD = process.env.AUTH_PASSWORD || 'warp-proxy-2024';

// 解析认证头
function parseAuth(header) {
  if (!header || !header.startsWith('Basic ')) return null;
  try {
    const decoded = Buffer.from(header.slice(6), 'base64').toString();
    const [user, pass] = decoded.split(':');
    if (pass === AUTH_PASSWORD) return true;
  } catch (e) {}
  return false;
}

const server = http.createServer((req, res) => {
  // 健康检查
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', time: Date.now() }));
    return;
  }

  // 验证认证
  if (!parseAuth(req.headers['proxy-authorization'])) {
    res.writeHead(407, {
      'Proxy-Authenticate': 'Basic realm="Proxy"',
      'Content-Type': 'text/plain'
    });
    res.end('Proxy Authentication Required');
    return;
  }

  // HTTP 代理
  const targetUrl = url.parse(req.url);
  const options = {
    hostname: targetUrl.hostname,
    port: targetUrl.port || 80,
    path: targetUrl.path,
    method: req.method,
    headers: req.headers
  };

  const proxyReq = http.request(options, (proxyRes) => {
    res.writeHead(proxyRes.statusCode, proxyRes.headers);
    proxyRes.pipe(res);
  });

  proxyReq.on('error', (e) => {
    res.writeHead(502);
    res.end('Proxy Error: ' + e.message);
  });

  req.pipe(proxyReq);
});

// HTTPS CONNECT 隧道
server.on('connect', (req, clientSocket, head) => {
  // 验证认证
  if (!parseAuth(req.headers['proxy-authorization'])) {
    clientSocket.write('HTTP/1.1 407 Proxy Authentication Required\r\n' +
      'Proxy-Authenticate: Basic realm="Proxy"\r\n' +
      '\r\n');
    clientSocket.end();
    return;
  }

  const [host, port] = req.url.split(':');
  const targetPort = port || 443;

  const serverSocket = net.connect(targetPort, host, () => {
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head && head.length) serverSocket.write(head);
    
    serverSocket.pipe(clientSocket);
    clientSocket.pipe(serverSocket);
  });

  serverSocket.on('error', (e) => {
    clientSocket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    clientSocket.end();
  });

  clientSocket.on('error', () => {
    serverSocket.end();
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Proxy server running on port ${PORT}`);
  console.log(`Auth password: ${AUTH_PASSWORD}`);
});
