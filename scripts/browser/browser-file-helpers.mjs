// Real, structured-cloneable OPFS handles stand in only for native picker UI.
// Native bytes persist across reloads/tabs. Fault controls wrap native handle methods.
export async function installFileHarness(target, { supported = true } = {}) {
  await target.addInitScript(({ supported }) => {
    const p = FileSystemFileHandle.prototype;
    const getFile = p.getFile;
    const createWritable = p.createWritable;
    window.__fileNative = { getFile, createWritable };
    window.__fileTest = { permission: 'granted', requestPermissionResult: 'granted', failWrite: false,
      corruptReadback: false, chosen: 'private.json', saveTarget: 'recovered.json', cancelOpen: false };
    window.__writes = 0;
    window.__fileReads = 0;
    p.queryPermission = async () => window.__fileTest.permission;
    p.requestPermission = async () => (window.__fileTest.permission = window.__fileTest.requestPermissionResult);
    p.getFile = async function () { window.__fileReads++; return getFile.call(this); };
    p.createWritable = async function (...args) {
      if (window.__fileTest.failWrite) throw new Error('Synthetic disk full');
      const writer = await createWritable.apply(this, args);
      const close = writer.close.bind(writer);
      writer.close = async () => {
        if (window.__fileTest.corruptReadback) {
          await writer.truncate(0); await writer.seek(0); await writer.write('{"corrupted":true}');
        }
        await close(); window.__writes++;
      };
      return writer;
    };
    window.showOpenFilePicker = supported ? async () => {
      if (window.__fileTest.cancelOpen) throw new DOMException('Cancelled', 'AbortError');
      return [await (await navigator.storage.getDirectory()).getFileHandle(window.__fileTest.chosen, { create: true })];
    } : undefined;
    window.showSaveFilePicker = supported ? async () =>
      (await navigator.storage.getDirectory()).getFileHandle(window.__fileTest.saveTarget, { create: true }) : undefined;
  }, { supported });
}
export async function disk(page, name = 'private.json', content) {
  return page.evaluate(async ({ name, content }) => {
    const h = await (await navigator.storage.getDirectory()).getFileHandle(name, { create: true });
    if (content !== undefined) {
      const w = await window.__fileNative.createWritable.call(h);
      await w.write(content); await w.close();
    }
    return (await window.__fileNative.getFile.call(h)).text();
  }, { name, content: content === undefined || typeof content === 'string' ? content : JSON.stringify(content) });
}
export async function chooseFile(page, data, name = 'private.json') {
  if (data !== undefined) await disk(page, name, data);
  await page.evaluate(name => { window.__fileTest.chosen = name; }, name);
  await page.getByRole('button', { name: /^(Open existing file|Buka file yang ada)$/ }).click();
}
export async function openFile(page, data, name = 'private.json') {
  await chooseFile(page, data, name);
  await page.getByRole('heading', { name: 'Overview', exact: true }).waitFor();
}
export async function kv(page, key, value, remove = false) {
  return page.evaluate(({ key, value, remove }) => new Promise((resolve, reject) => {
    const r = indexedDB.open('finerra-local-db');
    r.onsuccess = () => {
      const db = r.result, tx = db.transaction('finerra-kv', value !== undefined || remove ? 'readwrite' : 'readonly');
      const store = tx.objectStore('finerra-kv');
      const op = remove ? store.delete(key) : value === undefined ? store.get(key) : store.put(value, key);
      tx.oncomplete = () => { db.close(); resolve(op.result); };
      tx.onerror = () => reject(tx.error);
    }; r.onerror = () => reject(r.error);
  }), { key, value, remove });
}
export async function downloadText(page, button) {
  const downloading = page.waitForEvent('download'); await button.click();
  const stream = await (await downloading).createReadStream(); let text = '';
  for await (const chunk of stream) text += chunk;
  return text;
}

// Stable three direct destinations plus More. Tests must use the actual
// disclosure for overflowed pages, not keyboard shortcuts or hidden nodes.
export async function navigateTab(page, name, dock = page.locator('nav:visible')) {
  let trigger = dock.getByRole('button', { name, exact: true });
  if (!(await trigger.isVisible())) {
    const more = dock.getByRole('button', { name: /^(More|Lainnya)(,|$)/ });
    await more.click();
    trigger = dock.getByRole('button', { name, exact: true });
  }
  await trigger.click();
  await page.getByRole('heading', { name, exact: true }).waitFor();
}
