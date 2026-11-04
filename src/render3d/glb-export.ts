import { WebIO, Logger } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';

/**
 * Macht aus dem intern gespeicherten (Meshopt-komprimierten) GLB ein Standard-GLB,
 * das auch ältere Programme ohne Zusatz-Erweiterungen öffnen können.
 */
export async function toStandardGlb(b: Blob): Promise<Blob> {
  await MeshoptDecoder.ready;
  const io = new WebIO().setLogger(new Logger(Logger.Verbosity.WARN))
    .registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.readBinary(new Uint8Array(await b.arrayBuffer()));
  for (const ext of doc.getRoot().listExtensionsUsed()) {
    if (ext.extensionName === 'EXT_meshopt_compression') ext.dispose();
  }
  await doc.transform(dequantize());
  for (const ext of doc.getRoot().listExtensionsUsed()) {
    if (ext.extensionName === 'KHR_mesh_quantization') ext.dispose();
  }
  const out = await io.writeBinary(doc);
  return new Blob([out as BlobPart], { type: 'model/gltf-binary' });
}
