const DEFAULT_BRIDGE_SECRET = 'mill-vpn-bridge-secret';
const MAX_PATH_LENGTH = 4096;

function textResponse(body, status = 200) {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function parseIPv4(host) {
  const parts = String(host || '').split('.');
  if (parts.length !== 4) {
    return null;
  }
  const octets = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null;
    }
    if (part.length > 1 && part[0] === '0') {
      return null;
    }
    const value = Number(part);
    if (value < 0 || value > 255) {
      return null;
    }
    octets.push(value);
  }
  return octets;
}

function isBlockedIPv4(octets) {
  const [a, b, c] = octets;
  if (a === 0 || a === 10 || a === 127) {
    return true;
  }
  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }
  if (a === 169 && b === 254) {
    return true;
  }
  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }
  if (a === 192 && b === 168) {
    return true;
  }
  if (a === 192 && b === 0 && (c === 0 || c === 2)) {
    return true;
  }
  if (a === 198 && (b === 18 || b === 19)) {
    return true;
  }
  if (a === 198 && b === 51 && c === 100) {
    return true;
  }
  if (a === 203 && b === 0 && c === 113) {
    return true;
  }
  if (a >= 224) {
    return true;
  }
  return false;
}

function isBlockedIPv6(host) {
  let value = String(host || '').toLowerCase();
  if (!value.includes(':') || !/^[0-9a-f:.]+$/.test(value)) {
    return true;
  }

  if (value.includes('.')) {
    const lastColon = value.lastIndexOf(':');
    const octets = parseIPv4(value.slice(lastColon + 1));
    if (!octets) {
      return true;
    }
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    value = `${value.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColon = value.indexOf('::');
  let parts;
  if (doubleColon >= 0) {
    if (value.indexOf('::', doubleColon + 2) >= 0) {
      return true;
    }
    const left = value.slice(0, doubleColon);
    const right = value.slice(doubleColon + 2);
    const head = left ? left.split(':') : [];
    const tail = right ? right.split(':') : [];
    if (head.length + tail.length > 8) {
      return true;
    }
    parts = [
      ...head,
      ...Array(8 - head.length - tail.length).fill('0'),
      ...tail,
    ];
  } else {
    parts = value.split(':');
    if (parts.length !== 8) {
      return true;
    }
  }

  const hextets = [];
  for (const part of parts) {
    if (!/^[0-9a-f]{1,4}$/.test(part)) {
      return true;
    }
    hextets.push(parseInt(part, 16));
  }

  if (hextets.every((part) => part === 0)) {
    return true;
  }
  if (
    hextets.slice(0, 5).every((part) => part === 0) &&
    hextets[5] === 0xffff
  ) {
    return isBlockedIPv4([
      (hextets[6] >> 8) & 255,
      hextets[6] & 255,
      (hextets[7] >> 8) & 255,
      hextets[7] & 255,
    ]);
  }
  if (hextets.slice(0, 6).every((part) => part === 0)) {
    if (hextets[6] === 0 && hextets[7] === 1) {
      return true;
    }
    return isBlockedIPv4([
      (hextets[6] >> 8) & 255,
      hextets[6] & 255,
      (hextets[7] >> 8) & 255,
      hextets[7] & 255,
    ]);
  }

  const first = hextets[0];
  if ((first & 0xfe00) === 0xfc00) {
    return true;
  }
  if ((first & 0xffc0) === 0xfe80) {
    return true;
  }
  if ((first & 0xff00) === 0xff00) {
    return true;
  }
  return false;
}

function isValidDomainName(host) {
  if (!host || host.length > 253) {
    return false;
  }
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa')
  ) {
    return false;
  }
  const labels = host.split('.');
  if (labels.length < 2) {
    return false;
  }
  for (const label of labels) {
    if (!label || label.length > 63) {
      return false;
    }
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label)) {
      return false;
    }
  }
  return true;
}

function parseTarget(raw) {
  if (typeof raw !== 'string') {
    return null;
  }
  const value = raw.trim();
  if (!value) {
    return null;
  }
  let hostname = '';
  let port = 443;

  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end < 0) {
      return null;
    }
    hostname = value.slice(1, end);
    const rest = value.slice(end + 1);
    if (rest) {
      if (!rest.startsWith(':')) {
        return null;
      }
      port = parseInt(rest.slice(1), 10);
    }
  } else {
    const colonCount = (value.match(/:/g) || []).length;
    if (colonCount === 1) {
      const idx = value.lastIndexOf(':');
      hostname = value.slice(0, idx);
      port = parseInt(value.slice(idx + 1), 10);
    } else if (colonCount === 0) {
      hostname = value;
    } else {
      return null;
    }
  }

  hostname = hostname.trim().toLowerCase();
  if (!hostname) {
    return null;
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return null;
  }

  const ipv4 = parseIPv4(hostname);
  if (ipv4) {
    if (isBlockedIPv4(ipv4)) {
      return null;
    }
    return { hostname, port };
  }
  if (/^[0-9.]+$/.test(hostname)) {
    return null;
  }
  if (hostname.includes(':')) {
    if (isBlockedIPv6(hostname)) {
      return null;
    }
    return { hostname, port };
  }
  if (!isValidDomainName(hostname)) {
    return null;
  }
  return { hostname, port };
}

function buildTargetString(hostValue, port) {
  const host = String(hostValue || '').trim();
  if (!host) {
    return '';
  }
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end < 0) {
      return '';
    }
    const rest = host.slice(end + 1);
    if (rest.startsWith(':')) {
      return host;
    }
    return `${host}:${port}`;
  }
  const colons = (host.match(/:/g) || []).length;
  if (colons === 0) {
    return `${host}:${port}`;
  }
  if (colons === 1) {
    const idx = host.lastIndexOf(':');
    const maybePort = host.slice(idx + 1);
    if (/^\d+$/.test(maybePort)) {
      return host;
    }
    return `${host}:${port}`;
  }
  return `[${host}]:${port}`;
}

function formatHostForUrl(hostname) {
  return hostname.includes(':') ? `[${hostname}]` : hostname;
}

function isValidSni(value) {
  if (!value || value.length > 253) {
    return false;
  }
  return /^[A-Za-z0-9._\-:\[\]]+$/.test(value);
}

function safeCloseWebSocket(ws, code, reason) {
  if (!ws) {
    return;
  }
  try {
    if (ws.readyState === 2 || ws.readyState === 3) {
      return;
    }
    const canSendCode = Number.isInteger(code)
      && code >= 1000
      && code < 5000
      && code !== 1004
      && code !== 1005
      && code !== 1006
      && code !== 1015;
    if (canSendCode) {
      const safeReason = typeof reason === 'string' ? reason.slice(0, 120) : '';
      if (safeReason) {
        ws.close(code, safeReason);
      } else {
        ws.close(code);
      }
    } else {
      ws.close();
    }
  } catch (_) {
    try {
      ws.close();
    } catch (_) {}
  }
}

function sendSocketData(ws, data) {
  if (!ws || ws.readyState !== 1) {
    return;
  }
  try {
    if (typeof data === 'string' || data instanceof ArrayBuffer || ArrayBuffer.isView(data)) {
      ws.send(data);
      return;
    }
    if (typeof Blob !== 'undefined' && data instanceof Blob) {
      data.arrayBuffer().then((buffer) => {
        if (ws.readyState === 1) {
          try {
            ws.send(buffer);
          } catch (_) {}
        }
      }).catch(() => {});
      return;
    }
    if (data != null) {
      ws.send(String(data));
    }
  } catch (_) {}
}

function pipeWebSockets(source, destination) {
  source.addEventListener('message', (event) => {
    sendSocketData(destination, event.data);
  });
  source.addEventListener('close', (event) => {
    safeCloseWebSocket(destination, event.code, event.reason);
  });
  source.addEventListener('error', () => {
    safeCloseWebSocket(destination);
  });
}

export default {
  async fetch(request, env, ctx) {
    try {
      const upgradeHeader = request.headers.get('Upgrade') || '';
      if (upgradeHeader.toLowerCase() !== 'websocket') {
        return textResponse('Mill VPN Edge Node Active', 200);
      }

      const url = new URL(request.url);
      const secret = (env && env.BRIDGE_SECRET) || DEFAULT_BRIDGE_SECRET;
      const expectedPath = `/${secret}`;
      if (url.pathname !== expectedPath && !url.pathname.startsWith(`${expectedPath}/`)) {
        return textResponse('Forbidden', 403);
      }

      const hostValue = (url.searchParams.get('host') || url.searchParams.get('target') || '').trim();
      const portRaw = (url.searchParams.get('port') || '').trim();
      const port = portRaw ? Number(portRaw) : 443;
      if (!hostValue || !Number.isInteger(port) || port < 1 || port > 65535) {
        return textResponse('Invalid target', 400);
      }

      const target = parseTarget(buildTargetString(hostValue, port));
      if (!target) {
        return textResponse('Invalid target', 400);
      }

      let sni = (url.searchParams.get('sni') || '').trim() || target.hostname;
      if (!isValidSni(sni)) {
        return textResponse('Invalid sni', 400);
      }

      let origPath = url.searchParams.get('path') || '/';
      if (!origPath.startsWith('/')) {
        origPath = `/${origPath}`;
      }
      if (origPath.length > MAX_PATH_LENGTH || /[\r\n]/.test(origPath)) {
        return textResponse('Invalid path', 400);
      }

      const upstreamUrl = `https://${formatHostForUrl(target.hostname)}:${target.port}${origPath}`;
      const upstreamHeaders = new Headers();
      upstreamHeaders.set('Upgrade', 'websocket');
      upstreamHeaders.set('Connection', 'Upgrade');
      upstreamHeaders.set('Host', sni);
      upstreamHeaders.set('User-Agent', request.headers.get('User-Agent') || 'Mozilla/5.0');
      const incomingProtocol = request.headers.get('sec-websocket-protocol');
      if (incomingProtocol) {
        upstreamHeaders.set('sec-websocket-protocol', incomingProtocol);
      }

      let upstreamResponse;
      try {
        upstreamResponse = await fetch(upstreamUrl, {
          method: 'GET',
          headers: upstreamHeaders,
          redirect: 'manual',
        });
      } catch (error) {
        return textResponse(`Upstream connection failed: ${String(error && error.message || error)}`, 502);
      }

      const upstreamWs = upstreamResponse.webSocket;
      if (!upstreamWs) {
        return textResponse(`Upstream WebSocket failed (${upstreamResponse.status})`, 502);
      }
      if ('binaryType' in upstreamWs) {
        upstreamWs.binaryType = 'arraybuffer';
      }
      upstreamWs.accept();

      const [client, server] = Object.values(new WebSocketPair());
      if ('binaryType' in server) {
        server.binaryType = 'arraybuffer';
      }
      server.accept();

      pipeWebSockets(server, upstreamWs);
      pipeWebSockets(upstreamWs, server);

      const responseHeaders = new Headers();
      const upstreamProtocol = upstreamResponse.headers.get('sec-websocket-protocol');
      if (upstreamProtocol) {
        responseHeaders.set('sec-websocket-protocol', upstreamProtocol);
      }

      return new Response(null, {
        status: 101,
        webSocket: client,
        headers: responseHeaders,
      });
    } catch (_) {
      return textResponse('Bad Request', 400);
    }
  },
};
