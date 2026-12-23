const originalEmitWarning = process.emitWarning.bind(process);

process.emitWarning = ((warning: unknown, ...args: unknown[]) => {
  const message =
    typeof warning === "string"
      ? warning
      : warning instanceof Error
        ? warning.message
        : String(warning);
  if (message.includes("SQLite is an experimental feature")) {
    return;
  }
  return (originalEmitWarning as (...inner: unknown[]) => void)(warning, ...args);
}) as typeof process.emitWarning;
