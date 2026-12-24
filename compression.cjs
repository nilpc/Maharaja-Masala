const zlib = require("node:zlib");

const COMPRESSIBLE =
  /^(text\/|application\/(?:javascript|json|xml|ld\+json)|image\/svg\+xml)/i;
const MIN_BYTES = 1024;

function appendVary(res, value) {
  const current = res.getHeader("Vary");
  if (!current) {
    res.setHeader("Vary", value);
    return;
  }
  const parts = String(current)
    .split(",")
    .map((s) => s.trim().toLowerCase());
  if (!parts.includes(value.toLowerCase())) {
    res.setHeader("Vary", `${current}, ${value}`);
  }
}

function chooseEncoding(req) {
  const accept = String(req.headers["accept-encoding"] || "").toLowerCase();
  if (/\bbr\b/.test(accept)) return "br";
  if (/\bgzip\b/.test(accept)) return "gzip";
  return null;
}

function compressSync(buf, encoding) {
  return encoding === "br"
    ? zlib.brotliCompressSync(buf, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
      })
    : zlib.gzipSync(buf, { level: 6 });
}

function createStream(encoding) {
  return encoding === "br"
    ? zlib.createBrotliCompress({
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
      })
    : zlib.createGzip({ level: 6 });
}

function createCompression() {
  return (req, res, next) => {
    if (req.method === "HEAD" || req.headers.range) return next();
    const encoding = chooseEncoding(req);
    if (!encoding) return next();

    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    let stream = null;
    let decided = false;
    let skip = false;

    function shouldCompress(knownLength) {
      if (res.statusCode < 200 || res.statusCode === 204 || res.statusCode === 304)
        return false;
      if (res.getHeader("Content-Encoding")) return false;
      const type = String(res.getHeader("Content-Type") || "");
      if (!COMPRESSIBLE.test(type)) return false;
      appendVary(res, "Accept-Encoding");
      if (knownLength != null && knownLength < MIN_BYTES) return false;
      return true;
    }

    function ensureStream() {
      if (decided) return stream;
      decided = true;
      const headerLen = res.getHeader("Content-Length");
      const knownLen = headerLen != null ? Number(headerLen) : null;
      if (!shouldCompress(Number.isFinite(knownLen) ? knownLen : null)) {
        skip = true;
        return null;
      }
      res.removeHeader("Content-Length");
      res.setHeader("Content-Encoding", encoding);
      stream = createStream(encoding);
      stream.on("data", (chunk) => {
        if (!origWrite(chunk) && res.socket) {
          stream.pause();
          res.socket.once("drain", () => {
            if (!stream.destroyed) stream.resume();
          });
        }
      });
      stream.on("drain", () => res.emit("drain"));
      stream.on("end", () => origEnd());
      stream.on("error", () => {
        if (!res.writableEnded) origEnd();
      });
      res.on("close", () => {
        if (!res.writableEnded && stream && !stream.destroyed) stream.destroy();
      });
      return stream;
    }

    res.write = (chunk, enc, cb) => {
      if (skip) return origWrite(chunk, enc, cb);
      const s = ensureStream();
      if (!s) return origWrite(chunk, enc, cb);
      return s.write(chunk, enc, cb);
    };

    res.end = (chunk, enc, cb) => {
      if (typeof chunk === "function") {
        cb = chunk;
        chunk = undefined;
        enc = undefined;
      } else if (typeof enc === "function") {
        cb = enc;
        enc = undefined;
      }
      if (skip) return origEnd(chunk, enc, cb);
      if (stream) {
        if (cb) res.once("finish", cb);
        if (chunk !== undefined) stream.end(chunk, enc);
        else stream.end();
        return res;
      }
      if (!decided && chunk !== undefined) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, enc);
        decided = true;
        if (shouldCompress(buf.length)) {
          try {
            const compressed = compressSync(buf, encoding);
            res.setHeader("Content-Encoding", encoding);
            res.setHeader("Content-Length", String(compressed.length));
            return origEnd(compressed, cb);
          } catch {
            // Fall through to uncompressed output
          }
        }
        skip = true;
        return origEnd(buf, cb);
      }
      skip = true;
      return origEnd(chunk, enc, cb);
    };

    next();
  };
}

module.exports = { createCompression };
