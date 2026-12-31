#!/usr/bin/env node
// What the package needs beside its code: the sample desk for `cliaas demo`, and the guide.
import { cpSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(here, '../..');
cpSync(resolve(root, 'fixtures/demo-desk'), resolve(here, 'fixtures/demo-desk'), { recursive: true });
cpSync(resolve(root, 'WIZARD'), resolve(here, 'WIZARD'), { recursive: true });
