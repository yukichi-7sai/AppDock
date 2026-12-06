export const generationServerNameKey = (name: string) => name.trim().normalize('NFC').toLowerCase();

export function duplicateGenerationServerName(
  servers: readonly { id: string; name: string }[],
  id: string,
  name: string,
) {
  const candidate = generationServerNameKey(name);
  const previous = servers.find((server) => server.id === id);
  return (
    (!previous || generationServerNameKey(previous.name) !== candidate) &&
    servers.some((server) => server.id !== id && generationServerNameKey(server.name) === candidate)
  );
}
