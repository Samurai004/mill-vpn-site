import { connect } from 'cloudflare:sockets';

let userID = 'cb6feec1-af26-4cbe-bb46-bacad2da857e';
let proxyIP = '';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toUint8Array(data) {
  if (data instanceof ArrayBuffer) {
    return new Uint8Array(data);
  }
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof data === 'string') {
    return textEncoder.encode(data);
  }
  return new Uint8Array(0);
}

function concatUint8Arrays(a, b) {
  const result = new Uint8Array(a.length + b.length);
  result.set(a, 0);
  result.set(b, a.length);
  return result;
}

function uuidBytesToString(bytes) {
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join('-');
}

function formatIPv6(bytes) {
  const parts = [];
  for (let i = 0; i < 16; i += 2) {
    parts.push(((bytes[i] << 8) | bytes[i + 1]).toString(16));
  }
  return parts.join(':');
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

function parseVlessHeader(buffer) {
  if (buffer.length === 0) {
    return {};
  }
  if (buffer[0] !== 0) {
    return { error: 'invalid version' };
  }
  if (buffer.length < 18) {
    return {};
  }

  const uuid = uuidBytesToString(buffer.subarray(1, 17));
  const addonsLength = buffer[17];
  let offset = 18 + addonsLength;

  if (buffer.length < offset + 4) {
    return {};
  }

  const command = buffer[offset];
  offset += 1;

  const port = (buffer[offset] << 8) | buffer[offset + 1];
  offset += 2;

  const addressType = buffer[offset];
  offset += 1;

  let address = '';

  if (addressType === 1) {
    if (buffer.length < offset + 4) {
      return {};
    }
    address = [
      buffer[offset],
      buffer[offset + 1],
      buffer[offset + 2],
      buffer[offset + 3],
    ].join('.');
    offset += 4;
  } else if (addressType === 2) {
    if (buffer.length < offset + 1) {
      return {};
    }
    const domainLength = buffer[offset];
    offset += 1;
    if (buffer.length < offset + domainLength) {
      return {};
    }
    address = textDecoder.decode(buffer.subarray(offset, offset + domainLength));
    offset += domainLength;
  } else if (addressType === 3) {
    if (buffer.length < offset + 16) {
      return {};
    }
    address = formatIPv6(buffer.subarray(offset, offset + 16));
    offset += 16;
  } else {
    return { error: 'invalid address type' };
  }

  return {
    header: {
      uuid,
      command,
      port,
      addressType,
      address,
      headerLength: offset,
    },
  };
}

function base64ToArrayBuffer(input) {
  if (!input) {
    return { earlyData: null, error: null };
  }
  try {
    const raw = input.split(',')[0].trim();
    if (!raw) {
      return { earlyData: null, error: null };
    }
    let normalized = raw.replace(/-/g, '+').replace(/_/g, '/');
    while (normalized.length % 4) {
      normalized += '=';
    }
    const binary = atob(normalized);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return { earlyData: bytes.buffer, error: null };
  } catch (error) {
    return { earlyData: null, error: String(error) };
  }
}

function safeCloseWebSocket(ws) {
  try {
    if (ws.readyState === 1) {
      ws.close();
    }
  } catch (_) {}
}

function makeReadableWebSocketStream(ws, earlyDataHeader) {
  let cancelled = false;
  let closed = false;

  return new ReadableStream({
    start(controller) {
      const closeController = () => {
        if (closed) {
          return;
        }
        closed = true;
        cancelled = true;
        try {
          controller.close();
        } catch (_) {}
      };

      ws.addEventListener('message', (event) => {
        if (cancelled) {
          return;
        }
        const chunk = toUint8Array(event.data);
        if (chunk.length) {
          try {
            controller.enqueue(chunk);
          } catch (_) {}
        }
      });

      ws.addEventListener('close', () => {
        closeController();
        safeCloseWebSocket(ws);
      });

      ws.addEventListener('error', () => {
        closeController();
        safeCloseWebSocket(ws);
      });

      const { earlyData, error } = base64ToArrayBuffer(earlyDataHeader);
      if (!error && earlyData) {
        try {
          controller.enqueue(new Uint8Array(earlyData));
        } catch (_) {}
      }
    },
    cancel() {
      if (cancelled) {
        return;
      }
      cancelled = true;
      closed = true;
      safeCloseWebSocket(ws);
    },
  });
}

function parseProxyIP(fallbackPort) {
  const value = String(proxyIP || '').trim();
  if (!value) {
    return null;
  }
  let hostname = value;
  let port = fallbackPort;

  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end > 0) {
      hostname = value.slice(1, end);
      const rest = value.slice(end + 1);
      if (rest.startsWith(':')) {
        const parsed = parseInt(rest.slice(1), 10);
        if (Number.isFinite(parsed) && parsed > 0 && parsed < 65536) {
          port = parsed;
        }
      }
    }
  } else if (value.split(':').length === 2) {
    const [host, portValue] = value.split(':');
    hostname = host;
    const parsed = parseInt(portValue, 10);
    if (Number.isFinite(parsed) && parsed > 0 && parsed < 65536) {
      port = parsed;
    }
  }

  hostname = hostname.trim();
  if (!hostname || !port) {
    return null;
  }
  return { hostname, port };
}

async function connectRemote(address, port, allowProxyFallback = true) {
  const targets = [{ hostname: address, port }];
  if (allowProxyFallback) {
    const fallback = parseProxyIP(port);
    if (fallback && (fallback.hostname !== address || fallback.port !== port)) {
      targets.push(fallback);
    }
  }

  let lastError = null;
  for (const target of targets) {
    let socket = null;
    try {
      socket = connect(target);
      if (socket.opened && typeof socket.opened.then === 'function') {
        await socket.opened;
      }
      return socket;
    } catch (error) {
      lastError = error;
      if (socket) {
        try {
          socket.close();
        } catch (_) {}
      }
    }
  }
  throw lastError || new Error('unable to connect');
}

async function handleSession(readable, ws, targetOverride) {
  const reader = readable.getReader();
  let buffer = new Uint8Array(0);
  let header = null;

  try {
    while (!header) {
      const { value, done } = await reader.read();
      if (done) {
        safeCloseWebSocket(ws);
        return;
      }
      buffer = concatUint8Arrays(buffer, toUint8Array(value));
      if (buffer.length > 65536) {
        safeCloseWebSocket(ws);
        return;
      }
      const parsed = parseVlessHeader(buffer);
      if (parsed.error) {
        safeCloseWebSocket(ws);
        return;
      }
      if (parsed.header) {
        header = parsed.header;
      }
    }

    if (header.uuid.toLowerCase() !== userID.toLowerCase()) {
      safeCloseWebSocket(ws);
      return;
    }
    if (header.command !== 1) {
      safeCloseWebSocket(ws);
      return;
    }
    if (!targetOverride && (!header.address || !header.port)) {
      safeCloseWebSocket(ws);
      return;
    }

    const connectHost = targetOverride ? targetOverride.hostname : header.address;
    const connectPort = targetOverride ? targetOverride.port : header.port;

    let remoteSocket;
    try {
      remoteSocket = await connectRemote(connectHost, connectPort, !targetOverride);
    } catch (_) {
      safeCloseWebSocket(ws);
      try {
        await reader.cancel();
      } catch (_) {}
      return;
    }

    const remoteWriter = remoteSocket.writable.getWriter();
    const initialPayload = buffer.subarray(header.headerLength);
    if (initialPayload.length > 0) {
      try {
        await remoteWriter.write(initialPayload);
      } catch (_) {}
    }

    const remoteToWs = (async () => {
      const remoteReader = remoteSocket.readable.getReader();
      try {
        while (true) {
          const { value, done } = await remoteReader.read();
          if (done) {
            break;
          }
          if (ws.readyState === 1) {
            try {
              ws.send(value);
            } catch (_) {}
          }
        }
      } catch (_) {
      } finally {
        try {
          remoteReader.releaseLock();
        } catch (_) {}
        safeCloseWebSocket(ws);
      }
    })();

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }
        const chunk = toUint8Array(value);
        if (chunk.length) {
          await remoteWriter.write(chunk);
        }
      }
    } catch (_) {
    } finally {
      try {
        await remoteWriter.close();
      } catch (_) {}
      try {
        remoteSocket.close();
      } catch (_) {}
      await remoteToWs.catch(() => {});
    }
  } catch (_) {
    safeCloseWebSocket(ws);
  } finally {
    try {
      reader.releaseLock();
    } catch (_) {}
  }
}

export default {
  async fetch(request, env, ctx) {
    try {
      const upgradeHeader = request.headers.get('Upgrade') || '';
      if (upgradeHeader.toLowerCase() !== 'websocket') {
        return new Response('Mill VPN Edge Node Active', {
          status: 200,
          headers: {
            'content-type': 'text/plain; charset=utf-8',
          },
        });
      }

      const requestUrl = new URL(request.url);
      const targetRaw = requestUrl.searchParams.get('target');
      let targetOverride = null;
      if (targetRaw !== null && targetRaw.trim() !== '') {
        targetOverride = parseTarget(targetRaw);
        if (!targetOverride) {
          return new Response('Invalid target', {
            status: 400,
            headers: {
              'content-type': 'text/plain; charset=utf-8',
            },
          });
        }
      }

      const earlyDataHeader = request.headers.get('sec-websocket-protocol') || '';
      const [client, server] = Object.values(new WebSocketPair());
      server.accept();

      const readable = makeReadableWebSocketStream(server, earlyDataHeader);
      const session = handleSession(readable, server, targetOverride).catch(() => {
        safeCloseWebSocket(server);
      });

      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(session);
      }

      return new Response(null, {
        status: 101,
        webSocket: client,
      });
    } catch (_) {
      return new Response('Bad Request', { status: 400 });
    }
  },
};
