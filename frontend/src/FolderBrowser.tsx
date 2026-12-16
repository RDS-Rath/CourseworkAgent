import { useState } from "react";
import { isSupportedSourceName } from "./sources/intake";

export interface Directory extends FileSystemDirectoryHandle {
  values(): AsyncIterableIterator<Directory | FileSystemFileHandle>;
  requestPermission(settings: {mode: "read"}): Promise<PermissionState>;
}
export async function chooseDirectory(): Promise<Directory> {
  return (window as unknown as {showDirectoryPicker(o: {mode: "read"}): Promise<Directory>}).showDirectoryPicker({mode:"read"});
}
async function handleStore(key: string, value?: Directory) {
  const db = await new Promise<IDBDatabase>((resolve,reject) => {
    const request = indexedDB.open("courseworkagent-folders",1);
    request.onupgradeneeded = () => request.result.createObjectStore("folders");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<Directory | undefined>((resolve,reject) => {
      const tx = db.transaction("folders",value ? "readwrite" : "readonly");
      const store = tx.objectStore("folders");
      const request = value ? store.put(value,key) : store.get(key);
      tx.oncomplete = () => resolve(value || request.result as Directory);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}
export async function saveDirectory(dir: Directory) {
  const key = crypto.randomUUID();
  await handleStore(key,dir);
  return key;
}
export function FolderBrowser({folderKey,onFiles}:{folderKey:string; onFiles:(files:File[])=>void}) {
  const [opened,setOpened] = useState(false);
  const [entries,setEntries] = useState<(Directory | FileSystemFileHandle)[]>([]);
  const [stack,setStack] = useState<Directory[]>([]);
  const [error,setError] = useState("");
  async function browse(path: Directory[]) {
    try {
      const dir = path[path.length-1];
      const found = [];
      for await (const entry of dir.values()) {
        if (entry.kind === "directory" || isSupportedSourceName(entry.name)) found.push(entry);
      }
      setEntries(found.sort((a,b)=>a.name.localeCompare(b.name)));
      setStack(path);setOpened(true);setError("");
    } catch { setError("Could not read this folder."); }
  }
  async function open() {
    try {
      const dir = await handleStore(folderKey);
      if (!dir || await dir.requestPermission({mode:"read"}) !== "granted") throw Error();
      await browse([dir]);
    } catch { setError("Folder access is unavailable. Check that the folder exists and allow read access."); }
  }
  return <section className="folder-bar"><button className="btn btn-secondary btn-small" onClick={()=>opened?setOpened(false):void open()}>{opened?"Close folder":"Browse linked folder"}</button>
    {error && <span role="alert">{error}</span>}
    {opened && <div className="folder-list"><strong>{stack.map(d=>d.name).join(" / ")}</strong>
      {stack.length>1 && <button onClick={()=>void browse(stack.slice(0,-1))}>Up one folder</button>}
      {entries.length===0 && <span>No supported files here.</span>}
      {entries.map(entry=><button className="btn btn-secondary btn-small" key={entry.name} onClick={async()=>{
        if(entry.kind==="directory") await browse([...stack,entry]);
        else try {onFiles([await entry.getFile()]);} catch {setError("Could not read this file.");}
      }}>{entry.kind==="directory" ? entry.name + "/" : "Import " + entry.name}</button>)}</div>}
  </section>;
}