/// The project on GitHub, as `owner/name`. Empty: Jetto has no page there yet, so nothing in the app links to one, and Send feedback is
/// hidden. Set it together with RELEASES and KEYS in apps/desktop/src/update/source.rs.
export const REPO = ''
/// In the demo a made-up one, so that the tests see every link.
export const EXAMPLE = 'jetto-example/jetto'
export const demo = import.meta.env?.MODE === 'demo'
