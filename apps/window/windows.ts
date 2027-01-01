// Setup compares the numeric version of jetto.exe. Explorer reads its strings and its first icon group.
import { readFileSync, writeFileSync } from 'node:fs'
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit'

export function windowsProgram(program: string, icon: string, version: string, setup: boolean) {
  const exe = NtExecutable.from(readFileSync(program), { ignoreCert: true })
  const resources = NtExecutableResource.from(exe)
  const [info] = Resource.VersionInfo.fromEntries(resources.entries)
  info.setFileVersion(version)
  info.setProductVersion(version)
  // Electron reads ProductName from this file when naming its Start menu shortcut, even after app.setName().
  const product = setup ? 'Jetto' : 'Jetto (unpacked)'
  for (const language of info.getAllLanguagesForStringValues()) {
    info.setStringValues(language, {
      CompanyName: 'Jetto', FileDescription: 'Jetto', ProductName: product, InternalName: 'Jetto',
      OriginalFilename: 'jetto.exe', LegalCopyright: 'Apache-2.0', FileVersion: version, ProductVersion: version,
    })
  }
  info.outputToResourceEntries(resources.entries)
  const [group] = Resource.IconGroupEntry.fromEntries(resources.entries)
  const icons = Data.IconFile.from(readFileSync(icon)).icons.map(item => item.data)
  Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, icons)
  resources.outputResource(exe)
  writeFileSync(program, new Uint8Array(exe.generate()))
}
