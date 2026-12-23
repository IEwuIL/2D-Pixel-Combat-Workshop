import express from 'express';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createServer as createViteServer } from 'vite';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '50mb' }));

let ffmpegAvailable = false;
{
  const check = spawn('ffmpeg', ['-version']);
  check.on('error', () => {
    ffmpegAvailable = false;
  });
  check.on('close', (code) => {
    ffmpegAvailable = code === 0;
  });
}

/** Health check + ffmpeg capability endpoint */
app.get('/api/capabilities', (_req, res) => {
  res.json({ ffmpeg: ffmpegAvailable });
});

/**
 * In-memory chunked video export sessions backed by temp directory + ffmpeg H.264 encode.
 * Keeps browser memory flat while producing genuine 1280x720 30fps H.264 MP4 files.
 */
interface ExportSession {
  dir: string;
  fps: number;
  width: number;
  height: number;
  frameCount: number;
  createdAt: number;
}

const sessions = new Map<string, ExportSession>();

app.post('/api/export-video/start', (req, res) => {
  const fps = Number(req.body?.fps) || 30;
  const width = Number(req.body?.width) || 1280;
  const height = Number(req.body?.height) || 720;
  const id = `ffrs_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${id}_`));
  sessions.set(id, { dir, fps, width, height, frameCount: 0, createdAt: Date.now() });
  res.json({ sessionId: id });
});

app.post('/api/export-video/frame', (req, res) => {
  const { sessionId, frames } = req.body as {
    sessionId?: string;
    frames?: Array<{ index: number; dataUrl: string }>;
  };
  if (!sessionId || !sessions.has(sessionId) || !Array.isArray(frames)) {
    res.status(400).json({ error: '无效的导出会话或帧数据' });
    return;
  }
  const session = sessions.get(sessionId)!;
  try {
    for (const f of frames) {
      const commaIdx = f.dataUrl.indexOf(',');
      const b64 = commaIdx >= 0 ? f.dataUrl.slice(commaIdx + 1) : f.dataUrl;
      const buf = Buffer.from(b64, 'base64');
      const filename = `frame_${String(f.index).padStart(5, '0')}.png`;
      fs.writeFileSync(path.join(session.dir, filename), buf);
      session.frameCount = Math.max(session.frameCount, f.index + 1);
    }
    res.json({ ok: true, count: session.frameCount });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.post('/api/export-video/finish', (req, res) => {
  const { sessionId, filename } = req.body as { sessionId?: string; filename?: string };
  if (!sessionId || !sessions.has(sessionId)) {
    res.status(400).json({ error: '无效的导出会话' });
    return;
  }
  const session = sessions.get(sessionId)!;
  sessions.delete(sessionId);

  const safeName = (filename || 'performance.mp4').replace(/[^a-zA-Z0-9._-]/g, '_');
  const outPath = path.join(session.dir, safeName);
  const inputPattern = path.join(session.dir, 'frame_%05d.png');

  const cleanup = () => {
    try {
      fs.rmSync(session.dir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup errors
    }
  };

  const args = [
    '-y',
    '-framerate',
    String(session.fps),
    '-i',
    inputPattern,
    '-vf',
    `scale=${session.width}:${session.height}`,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(session.fps),
    '-movflags',
    '+faststart',
    outPath,
  ];

  const proc = spawn('ffmpeg', args);
  let stderr = '';
  proc.stderr.on('data', (d) => {
    stderr += d.toString();
  });

  proc.on('error', (err) => {
    cleanup();
    res.status(500).json({ error: `ffmpeg 启动失败: ${err.message}` });
  });

  proc.on('close', (code) => {
    if (code !== 0 || !fs.existsSync(outPath)) {
      cleanup();
      res.status(500).json({ error: `ffmpeg 编码失败 (code ${code}): ${stderr.slice(-400)}` });
      return;
    }
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    const stream = fs.createReadStream(outPath);
    stream.on('close', cleanup);
    stream.pipe(res);
  });
});

// Cleanup stale temp export sessions every 10 minutes
setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    if (now - session.createdAt > 10 * 60 * 1000) {
      try {
        fs.rmSync(session.dir, { recursive: true, force: true });
      } catch {
        // ignore
      }
      sessions.delete(id);
    }
  }
}, 10 * 60 * 1000);

async function start() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FFRS 2D 战斗演出工坊服务已启动: http://localhost:${PORT}`);
  });
}

start();
