export function canUseConversation({ isTrusted, remoteName, storageScheme }: {
  isTrusted: boolean;
  remoteName: string | undefined;
  storageScheme: string;
}): boolean {
  return isTrusted && storageScheme === "file" &&
    (remoteName === undefined || remoteName === "" || remoteName === "wsl");
}
