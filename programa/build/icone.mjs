import * as ResEdit from 'resedit';
import * as PELibrary from 'pe-library';
import fs from 'fs';
const [exe, ico] = process.argv.slice(2);
const bin = PELibrary.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
const res = PELibrary.NtExecutableResource.from(bin);
const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(ico));
const grupos = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const id = grupos.length ? grupos[0].id : 1, lang = grupos.length ? grupos[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, id, lang, iconFile.icons.map(i => i.data));
const vers = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
for (const v of vers) {
  v.setStringValues({ lang: 1033, codepage: 1200 }, { ProductName: 'Telinha', FileDescription: 'Telinha', CompanyName: 'Telinha', OriginalFilename: 'Telinha.exe', InternalName: 'Telinha' });
  v.setFileVersion(1, 0, 0, 0, 1033); v.setProductVersion(1, 0, 0, 0, 1033);
  v.outputToResourceEntries(res.entries);
}
res.outputResource(bin);
fs.writeFileSync(exe, Buffer.from(bin.generate()));
console.log('ícone trocado; grupos', grupos.length, 'versões', vers.length);
