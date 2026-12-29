/**
 * Signs a Windows program when there is a certificate to do it with: RUNE_SIGN_CERTIFICATE is the
 * thumbprint of one in the certificate store of the person who builds. The key stays there; nothing
 * of it is ever in a file or a variable. Without it the files are made as before, unsigned.
 *
 * RUNE_SIGN_TIMESTAMP is the server that confirms the time, so that the signature outlives the
 * certificate.
 */
import { execFileSync } from "node:child_process";

const certificate = process.env.RUNE_SIGN_CERTIFICATE?.replace(/\s/g, "").toUpperCase();
export const signs = Boolean(certificate);

const SIGN = `
  $ErrorActionPreference = 'Stop'
  $with = Get-ChildItem Cert:\\CurrentUser\\My, Cert:\\LocalMachine\\My -CodeSigningCert |
    Where-Object { $_.Thumbprint -eq $env:RUNE_CERTIFICATE -and $_.HasPrivateKey } | Select-Object -First 1
  if (-not $with) { throw 'The certificate to sign with is not in the store of this account.' }
  $made = Set-AuthenticodeSignature -LiteralPath $env:RUNE_FILE -Certificate $with -HashAlgorithm SHA256 -IncludeChain NotRoot -TimestampServer $env:RUNE_TIMESTAMP
  if ($made.Status -ne 'Valid') { throw "$($made.Status): $($made.StatusMessage)" }
`;

export function sign(file) {
  if (!signs) return;
  if (!/^[0-9A-F]{40}$/.test(certificate))
    throw new Error("RUNE_SIGN_CERTIFICATE is not a thumbprint of 40 characters");
  execFileSync("powershell", ["-NoProfile", "-Command", SIGN], {
    env: {
      ...process.env,
      PSModulePath: "",
      RUNE_FILE: file,
      RUNE_CERTIFICATE: certificate,
      RUNE_TIMESTAMP: process.env.RUNE_SIGN_TIMESTAMP ?? "http://timestamp.digicert.com",
    },
    stdio: "inherit",
  });
  console.log(`signed ${file}`);
}
