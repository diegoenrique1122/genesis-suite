// Gancho de resolución: si una ruta relativa sin extensión falla, se reintenta con .js y luego con .jsx.
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    const relative = specifier.startsWith('./') || specifier.startsWith('../');
    const hasExtension = /\.[cm]?[jt]sx?$/.test(specifier);
    if (!relative || hasExtension || error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    for (const extension of ['.js', '.jsx']) {
      try {
        return await nextResolve(specifier + extension, context);
      } catch {
        // se prueba la siguiente extensión
      }
    }
    throw error;
  }
}
