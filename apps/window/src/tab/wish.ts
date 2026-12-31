// Chromium can ask for both devices at once. Neither one stands for the other.
export function wish(permission: string, media?: string) {
  switch (permission) {
    case 'media': return media === 'video' ? 'camera' : media === 'audio' ? 'microphone' : undefined
    case 'geolocation': case 'geolocation-approximate': return 'place'
    case 'clipboard-read': return 'clipboard'
    case 'notifications': return 'notifications'
    case 'sensors': return 'sensors'
    case 'fileSystem': return 'files'
    case 'local-fonts': return 'fonts'
    case 'midiSysex': return 'midi'
  }
}
