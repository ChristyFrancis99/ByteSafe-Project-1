import { readFileSync } from 'node:fs';
import { Agent } from 'node:https';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command }) => {
  const config = { plugins: [react()] };
  if (command === 'serve') {
    const cert = readFileSync(new URL('../backend/localhost-cert.pem', import.meta.url));
    const key = readFileSync(new URL('../backend/localhost-key.pem', import.meta.url));
    const api = { target: 'https://127.0.0.1:4000', agent: new Agent({ ca: cert }) };
    config.server = { host: '127.0.0.1', port: 5173, https: { key, cert }, proxy: { '/api': api } };
    config.preview = config.server;
  }
  return config;
});
