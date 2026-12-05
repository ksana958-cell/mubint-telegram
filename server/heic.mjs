import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const exec = promisify(execFile);
const fail = (message, status = 400) => Object.assign(new Error(message), {status});
let active = 0;
export function isHeicContainer(bytes) {
  if (bytes.length < 16 || bytes.toString('ascii',4,8) !== 'ftyp') return false;
  const length = bytes.readUInt32BE(0);
  if (length < 16 || length > Math.min(bytes.length,4096) || length % 4) return false;
  const brands = new Set(['heic','heix','hevc','hevx','heim','heis','hevm','hevs','mif1','msf1']);
  for (let i=8;i<length;i+=4) if (i!==12 && brands.has(bytes.toString('ascii',i,i+4))) return true;
  return false;
}
export async function convertHeic(bytes) {
  if (active >= 2) throw fail('Обработка фото занята. Попробуй через несколько секунд.', 429);
  active++;
  let dir;
  try {
    dir = await mkdtemp(join(tmpdir(),'campus-heic-'));
    const input=join(dir,'input.heic'), output=join(dir,'output.jpg');
    await writeFile(input, bytes, {mode:0o600});
    await exec('convert', ['-limit','thread','2','-limit','memory','128MiB','-limit','map','128MiB','-limit','disk','128MiB','-limit','width','12000','-limit','height','12000','-limit','area','64MP','-limit','time','20','heic:'+input+'[0]','-auto-orient','-resize','2400x2400>','-background','white','-alpha','remove','-strip','-quality','88','jpeg:'+output], {timeout:25000,maxBuffer:65536,env:{...process.env,MAGICK_TEMPORARY_PATH:dir}});
    if ((await stat(output)).size > 4*1024*1024) throw fail('Фото слишком большое после обработки.',413);
    const result = await readFile(output);
    if (result.length < 4 || result[0]!==255 || result[1]!==216 || result.at(-2)!==255 || result.at(-1)!==217) throw fail('Не удалось преобразовать HEIC.');
    return result;
  } catch (error) {
    if (error.status) throw error;
    if (error.code === 'ENOENT') throw fail('Конвертер HEIC недоступен. Сообщи администратору.',503);
    throw fail('Не удалось открыть HEIC/HEIF. Попробуй другой снимок.');
  } finally { active--; if(dir) await rm(dir,{recursive:true,force:true}).catch(()=>{}); }
}
