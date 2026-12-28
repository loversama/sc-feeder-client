/**
 * Has this PC no settings yet? Asked once, before any settings file is opened (opening one writes it), so this must
 * stay the first import of app-main.ts.
 */
import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

export const firstStart: boolean = !fs.existsSync(path.join(app.getPath('userData'), 'config.json'));
