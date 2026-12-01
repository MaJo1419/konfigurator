import { describe, expect, it } from 'vitest';
import { expandZips, readZip } from './unzip';

// ZIP mit Ordner, UTF-8-Namen, Deflate + unkomprimiert, Mac-Beiwerk und Textdatei
const ZIP = 'UEsDBBQAAAgIABhtgV2vV6jvCAAAAJYAAAARAAAAUHVtcGUvR3LDtsOfZS5nbGJz93FyH3wIAFBLAwQUAAAIAAAYbYFdJ2WMRA0AAAANAAAAEQAAAFB1bXBlL0dyw7bDn2Uuc3RwSVNPLTEwMzAzLTIxO1BLAwQUAAAAAAAYbYFdgxbcjAEAAAABAAAAEAAAAF9fTUFDT1NYLy5feC5nbGJ4UEsDBBQAAAAAABhtgV2sKpPYAgAAAAIAAAASAAAAUHVtcGUvbGllc21pY2gudHh0aGlQSwECFAMUAAAICAAYbYFdr1eo7wgAAACWAAAAEQAAAAAAAAAAAAAAgAEAAAAAUHVtcGUvR3LDtsOfZS5nbGJQSwECFAMUAAAIAAAYbYFdJ2WMRA0AAAANAAAAEQAAAAAAAAAAAAAAgAE3AAAAUHVtcGUvR3LDtsOfZS5zdHBQSwECFAMUAAAAAAAYbYFdgxbcjAEAAAABAAAAEAAAAAAAAAAAAAAAgAFzAAAAX19NQUNPU1gvLl94LmdsYlBLAQIUAxQAAAAAABhtgV2sKpPYAgAAAAIAAAASAAAAAAAAAAAAAACAAaIAAABQdW1wZS9saWVzbWljaC50eHRQSwUGAAAAAAQABAD8AAAA1AAAAAAA';
const zipFile = () => new File([Buffer.from(ZIP, 'base64')], 'Pumpe.zip');

describe('unzip', () => {
  it('liest Einträge und lässt Mac-Beiwerk weg', async () => {
    const e = await readZip(zipFile());
    expect(e.map((x) => x.path)).toEqual(['Pumpe/Größe.glb', 'Pumpe/Größe.stp', 'Pumpe/liesmich.txt']);
  });
  it('entpackt Deflate und unkomprimiert', async () => {
    const [glb, stp] = await readZip(zipFile());
    expect(await (await glb.file()).text()).toBe('GLB'.repeat(50));
    expect(await (await stp.file()).text()).toBe('ISO-10303-21;');
  });
  it('expandZips nimmt nur passende Dateien und lässt andere stehen', async () => {
    const other = new File(['x'], 'extra.glb');
    const out = await expandZips([zipFile(), other], /\.(glb|step|stp)$/i);
    expect(out.map((f) => f.name)).toEqual(['Größe.glb', 'Größe.stp', 'extra.glb']);
  });
  it('meldet kaputte Dateien verständlich', async () => {
    await expect(readZip(new File(['kein zip'], 'a.zip'))).rejects.toThrow(/beschädigt/);
  });
});
