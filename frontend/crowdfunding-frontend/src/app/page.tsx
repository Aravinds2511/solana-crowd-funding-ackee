"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useAnchorProgram, lamports, leU64 } from "@/lib/getProgram";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { BN } from "@coral-xyz/anchor";
import { PROGRAM_ID } from "@/config";

// Wallet UI must render client-side only
const WalletMultiButtonDynamic = dynamic(
  async () => (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  { ssr: false }
);

function deriveCampaignPda(creator: PublicKey, seed: BN) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("campaign"), creator.toBuffer(), leU64(BigInt(seed.toString()))],
    new PublicKey(PROGRAM_ID)
  )[0];
}

// Match your on-chain struct
interface CampaignAccount {
  creator: PublicKey;
  bump: number;
  goalLamports: BN;
  deadlineUnix: BN;
  totalRaised: BN;
  title: string;
  description: string;
  isWithdrawn: boolean;
  campaignSeed: BN;
}

export default function Page() {
  const { program, wallet, connection, idl, loading, error } = useAnchorProgram();

  // form state
  const [title, setTitle] = useState("My Campaign");
  const [description, setDescription] = useState("Demo on Devnet");
  const [goalSol, setGoalSol] = useState("0.1");
  const [deadlineSeconds, setDeadlineSeconds] = useState("120"); // from now
  const [seed, setSeed] = useState<string>(""); // set after mount to avoid SSR mismatch
  const [contribSol, setContribSol] = useState("0.02");

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    if (!seed) setSeed(String(Date.now())); // client-only
  }, [seed]);

  const creator = wallet?.publicKey ?? null;
  const campaignSeedBN = useMemo(() => new BN(seed || "0"), [seed]);
  const campaignPda = useMemo(
    () => (creator && seed ? deriveCampaignPda(creator, campaignSeedBN) : null),
    [creator, seed, campaignSeedBN]
  );

  const [status, setStatus] = useState<string>("");

  const nowUnix = () => Math.floor(Date.now() / 1000);

  const initCampaign = useCallback(async () => {
    if (!program || !creator || !campaignPda) {
      setStatus("Connect wallet and ensure seed is set.");
      return;
    }
    setStatus("Initializing...");
    try {
      const goalLamports = lamports(parseFloat(goalSol || "0"));
      const deadline = new BN(nowUnix() + parseInt(deadlineSeconds || "60", 10));

      await program.methods
        .initializeCampaign(title, description, goalLamports, deadline, campaignSeedBN)
        .accounts({
          creator,
          campaign: campaignPda,
          systemProgram: SystemProgram.programId,
        })
        .rpc();

      setStatus(`✅ Initialized campaign PDA: ${campaignPda.toBase58()}`);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(e);
      setStatus(`❌ Init failed: ${msg}`);
    }
  }, [program, creator, campaignPda, title, description, goalSol, deadlineSeconds, campaignSeedBN]);

  const contribute = useCallback(async () => {
    if (!program || !campaignPda || !wallet?.publicKey) {
      setStatus("Connect wallet and select a campaign.");
      return;
    }
    setStatus("Contributing...");
    try {
      const amount = lamports(parseFloat(contribSol || "0"));
      await program.methods
        .contribute(amount)
        .accounts({
          contributor: wallet.publicKey,
          campaign: campaignPda,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      setStatus(`✅ Contributed ${contribSol} SOL`);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(e);
      setStatus(`❌ Contribute failed: ${msg}`);
    }
  }, [program, wallet, campaignPda, contribSol]);

  const withdraw = useCallback(async () => {
    if (!program || !creator || !campaignPda) {
      setStatus("Only the creator can withdraw after conditions are met.");
      return;
    }
    setStatus("Withdrawing...");
    try {
      await program.methods
        .withdraw()
        .accounts({
          creator,
          campaign: campaignPda,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      setStatus("✅ Withdraw success");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(e);
      setStatus(`❌ Withdraw failed: ${msg}`);
    }
  }, [program, creator, campaignPda]);

  const fetchState = useCallback(async () => {
  if (!program || !campaignPda) {
    setStatus("Select or create a campaign first.");
    return;
  }
  setStatus("Fetching...");
  try {
    // Load raw account data
    const info = await connection.getAccountInfo(campaignPda);
    if (!info) {
      setStatus("❌ Fetch failed: account not found");
      return;
    }

    // Decode using Anchor coder (account name exactly as in your IDL: "campaign")
    const decoded = program.coder.accounts.decode<CampaignAccount>("campaign", info.data);

    const rentMin = await connection.getMinimumBalanceForRentExemption(402); // Campaign::SPACE
    const liveLamports = info.lamports;

    setStatus(
      [
        "📄 Campaign State:",
        `creator: ${decoded.creator.toBase58()}`,
        `bump: ${decoded.bump}`,
        `goalLamports: ${decoded.goalLamports.toString()}`,
        `deadlineUnix: ${decoded.deadlineUnix.toString()}`,
        `totalRaised: ${decoded.totalRaised.toString()}`,
        `title: ${decoded.title}`,
        `description: ${decoded.description}`,
        `isWithdrawn: ${decoded.isWithdrawn ? "true" : "false"}`,
        `lamports on account: ${liveLamports}`,
        `rent-exempt minimum: ${rentMin}`,
      ].join("\n")
    );
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(e);
    setStatus(`❌ Fetch failed: ${msg}`);
  }
}, [program, campaignPda, connection]);


  return (
    <main>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1 style={{ fontSize: 22, margin: 0 }}>Crowdfunding (Devnet)</h1>
        {mounted && <WalletMultiButtonDynamic />}
      </div>

      {/* status messages */}
      {!wallet?.connected && (
        <div style={{ marginTop: 12, color: "#555" }}>
          Connect your wallet to load the on-chain IDL.
        </div>
      )}
      {wallet?.connected && loading && (
        <div style={{ marginTop: 12, color: "#555" }}>Loading IDL from chain…</div>
      )}
      {wallet?.connected && error && (
        <div style={{ marginTop: 12, color: "crimson" }}>IDL error: {error}</div>
      )}
      {wallet?.connected && !loading && idl && (
        <div style={{ marginTop: 12, fontSize: 12, color: "#555" }}>
          IDL loaded (version: {(idl as { version?: string }).version ?? "unknown"})
        </div>
      )}

      <div style={{ marginTop: 18, padding: 12, border: "1px solid #ddd", borderRadius: 8 }}>
        <h3 style={{ marginTop: 0 }}>Create / Select Campaign</h3>
        <div style={{ display: "grid", gap: 8 }}>
          <label>
            Title{" "}
            <input value={title} onChange={(e) => setTitle(e.target.value)} style={{ width: "100%" }} />
          </label>
          <label>
            Description{" "}
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              style={{ width: "100%" }}
            />
          </label>
          <label>
            Goal (SOL){" "}
            <input
              value={goalSol}
              onChange={(e) => setGoalSol(e.target.value)}
              style={{ width: 160 }}
              type="number"
              step="0.01"
              min="0"
            />
          </label>
          <label>
            Deadline in seconds (from now){" "}
            <input
              value={deadlineSeconds}
              onChange={(e) => setDeadlineSeconds(e.target.value)}
              style={{ width: 160 }}
              type="number"
              min="1"
            />
          </label>
          <label>
            Campaign Seed (u64){" "}
            <input value={seed} onChange={(e) => setSeed(e.target.value)} style={{ width: 260 }} />
          </label>
          <div>
            <button onClick={initCampaign} disabled={!wallet?.connected}>
              Initialize Campaign
            </button>{" "}
            <button onClick={fetchState} disabled={!campaignPda}>
              Fetch State
            </button>
          </div>
          <div style={{ fontSize: 12, color: "#555" }}>
            {creator && (
              <>
                <div>Creator: {creator.toBase58()}</div>
                <div>Campaign PDA: {campaignPda?.toBase58() ?? "(connect & set seed)"}</div>
              </>
            )}
          </div>
        </div>
      </div>

      <div style={{ marginTop: 18, padding: 12, border: "1px solid #ddd", borderRadius: 8 }}>
        <h3 style={{ marginTop: 0 }}>Contribute</h3>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input
            value={contribSol}
            onChange={(e) => setContribSol(e.target.value)}
            style={{ width: 160 }}
            type="number"
            step="0.01"
            min="0"
          />
          <span>SOL</span>
          <button onClick={contribute} disabled={!wallet?.connected || !campaignPda}>
            Send Contribution
          </button>
        </div>
      </div>

      <div style={{ marginTop: 18, padding: 12, border: "1px solid #ddd", borderRadius: 8 }}>
        <h3 style={{ marginTop: 0 }}>Withdraw (creator only)</h3>
        <button onClick={withdraw} disabled={!wallet?.connected || !campaignPda}>
          Withdraw
        </button>
        <div style={{ marginTop: 8, fontSize: 12, color: "#777" }}>
          Note: Works only for the creator, after deadline, and goal reached.
        </div>
      </div>

      <pre
        style={{
          marginTop: 18,
          background: "#0b1021",
          color: "#cdd7ff",
          padding: 12,
          borderRadius: 8,
          whiteSpace: "pre-wrap",
          wordBreak: "break-word",
          minHeight: 80,
        }}
      >
        {status || "Logs will appear here..."}
      </pre>
    </main>
  );
}
