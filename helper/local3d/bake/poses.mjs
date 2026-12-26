// First frame of each pose the helper exported -> <dir>/poses.json: body.pose = { joint: {t, r, s} }.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

export async function poses(dir) {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const out = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.glb'))) {
    const [name, body] = file.split('.');
    const doc = await io.read(path.join(dir, file));
    const joints = {};
    for (const channel of doc.getRoot().listAnimations()[0].listChannels()) {
      const node = channel.getTargetNode();
      const value = [];
      channel.getSampler().getOutput().getElement(0, value);
      if (channel.getTargetPath() === 'weights') continue;
      joints[node.getName()] ??= { t: node.getTranslation(), r: node.getRotation(), s: node.getScale() };
      joints[node.getName()][channel.getTargetPath()[0]] = value;
    }
    (out[body] ??= {})[name] = joints;
  }
  fs.writeFileSync(path.join(dir, 'poses.json'), JSON.stringify(out));
}
