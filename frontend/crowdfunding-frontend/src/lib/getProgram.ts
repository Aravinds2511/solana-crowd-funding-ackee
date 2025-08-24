"use client";

import { AnchorProvider, BN, Idl, Program } from "@coral-xyz/anchor";
import { Connection, PublicKey, Transaction } from "@solana/web3.js";
import { useConnection, useWallet, WalletContextState } from "@solana/wallet-adapter-react";
import { PROGRAM_ID, RPC_ENDPOINT } from "@/config";
import { useEffect, useMemo, useState } from "react";

// Minimal wallet type AnchorProvider accepts
type AnchorWallet = {
  publicKey: PublicKey;
  signTransaction: <T extends Transaction | import("@solana/web3.js").VersionedTransaction>(tx: T) => Promise<T>;
  signAllTransactions: <T extends Transaction | import("@solana/web3.js").VersionedTransaction>(txs: T[]) => Promise<T[]>;
};

function asAnchorWallet(w: WalletContextState): AnchorWallet | null {
  if (w.publicKey && w.signTransaction && w.signAllTransactions) {
    return {
      publicKey: w.publicKey,
      signTransaction: w.signTransaction,
      signAllTransactions: w.signAllTransactions,
    };
  }
  return null;
}

export function useAnchorProgram() {
  const { connection } = useConnection();
  const wallet = useWallet();

  // 1) Connection (fallback if hook not ready)
  const conn = useMemo(
    () => connection ?? new Connection(RPC_ENDPOINT, "confirmed"),
    [connection]
  );

  // 2) Provider (requires a connected wallet)
  const [provider, setProvider] = useState<AnchorProvider | null>(null);
  useEffect(() => {
    const aw = asAnchorWallet(wallet);
    setProvider(aw ? new AnchorProvider(conn, aw, { commitment: "confirmed" }) : null);
  }, [conn, wallet]);

  // 3) Lazily fetch IDL from chain and create Program
  const [idl, setIdl] = useState<Idl | null>(null);
  const [program, setProgram] = useState<Program<Idl> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;

    async function go() {
      if (!provider) return;
      setLoading(true);
      setError(null);
      try {
        const pid = new PublicKey(PROGRAM_ID);
        const fetched: Idl | null = await Program.fetchIdl(pid, provider);
        if (!fetched) throw new Error("IDL not found on-chain. Run `anchor idl init/upgrade`.");
        if (cancelled) return;
        setIdl(fetched);
        setProgram(new Program<Idl>(fetched, provider));
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!cancelled) setError(msg);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void go();
    return () => {
      cancelled = true;
    };
  }, [provider]);

  return { program, wallet, connection: conn, idl, loading, error };
}

// helpers
export const bn = (n: number | string) => new BN(n);
export const lamports = (sol: number) => new BN(Math.floor(sol * 1_000_000_000));
export const leU64 = (seed: number | bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(seed));
  return b;
};
