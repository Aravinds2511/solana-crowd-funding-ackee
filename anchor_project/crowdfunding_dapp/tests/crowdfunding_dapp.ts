import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { SystemProgram, Keypair, PublicKey, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { expect } from "chai";
import { Crowdfunding } from "../target/types/crowdfunding";

describe("crowdfunding", () => {
  // Increase timeout because we wait for deadlines to pass
  const TEST_TIMEOUT_MS = 120_000;
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  const program = anchor.workspace.Crowdfunding as Program<Crowdfunding>;
  const creator = (provider.wallet as anchor.Wallet).publicKey;

  // Mirrors Campaign::SPACE in your Rust code.
  // 8 + 32 + 1 + 8 + 8 + 8 + (4+64) + (4+256) + 1 + 8 = 402 bytes
  const CAMPAIGN_SPACE = 402;

  const TITLE_MAX = 64;
  const DESC_MAX = 256;

  const leU64 = (seed: BN | number) =>
    new BN(seed).toArrayLike(Buffer, "le", 8);

  const deriveCampaignPda = (creatorPk: PublicKey, seed: BN | number) =>
    PublicKey.findProgramAddressSync(
      [Buffer.from("campaign"), creatorPk.toBuffer(), leU64(seed)],
      program.programId
    );

  const airdrop = async (to: PublicKey, sol = 2) => {
    const sig = await provider.connection.requestAirdrop(
      to,
      sol * LAMPORTS_PER_SOL
    );
    await provider.connection.confirmTransaction(sig, "confirmed");
  };

  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const nowUnix = () => Math.floor(Date.now() / 1000);

  it("initialize_campaign: happy path", async function () {
    this.timeout(TEST_TIMEOUT_MS);

    const campaignSeed = new BN(Date.now()); // unique per test
    const [campaignPda] = deriveCampaignPda(creator, campaignSeed);

    const goal = new BN(0.2 * LAMPORTS_PER_SOL);
    const deadline = new BN(nowUnix() + 20); // 20s in the future
    const title = "My first campaign";
    const desc = "Raising funds for a demo";

    await program.methods
      .initializeCampaign(title, desc, goal, deadline, campaignSeed)
      .accounts({
        creator,
        campaign: campaignPda,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    const c = await program.account.campaign.fetch(campaignPda);
    expect(c.creator.toBase58()).eq(creator.toBase58());
    expect(c.goalLamports.toString()).eq(goal.toString());
    expect(c.deadlineUnix.toString()).eq(deadline.toString());
    expect(c.totalRaised.toNumber()).eq(0);
    expect(c.title).eq(title);
    expect(c.description).eq(desc);
    expect(c.isWithdrawn).eq(false);
  });

  it("initialize_campaign: rejects invalid goal", async function () {
    this.timeout(TEST_TIMEOUT_MS);

    const seed = new BN(Date.now() + 1);
    const [pda] = deriveCampaignPda(creator, seed);
    const title = "t";
    const desc = "d";
    const goal = new BN(0); // invalid
    const deadline = new BN(nowUnix() + 10);

    try {
      await program.methods
        .initializeCampaign(title, desc, goal, deadline, seed)
        .accounts({
          creator,
          campaign: pda,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      expect.fail("Should have thrown InvalidGoal");
    } catch (e: any) {
      expect(e.error.errorMessage).to.include("Goal must be > 0");
    }
  });

  it("initialize_campaign: rejects past deadline", async function () {
    this.timeout(TEST_TIMEOUT_MS);

    const seed = new BN(Date.now() + 2);
    const [pda] = deriveCampaignPda(creator, seed);
    const title = "t";
    const desc = "d";
    const goal = new BN(1);
    const deadline = new BN(nowUnix() - 1); // past

    try {
      await program.methods
        .initializeCampaign(title, desc, goal, deadline, seed)
        .accounts({
          creator,
          campaign: pda,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      expect.fail("Should have thrown InvalidDeadline");
    } catch (e: any) {
      expect(e.error.errorMessage).to.include("Deadline must be in the future");
    }
  });

  it("initialize_campaign: rejects too-long title/description", async function () {
    this.timeout(TEST_TIMEOUT_MS);

    const seed = new BN(Date.now() + 3);
    const [pda] = deriveCampaignPda(creator, seed);
    const goal = new BN(1);
    const deadline = new BN(nowUnix() + 10);
    const longTitle = "x".repeat(TITLE_MAX + 1);
    const longDesc = "y".repeat(DESC_MAX + 1);

    try {
      await program.methods
        .initializeCampaign(longTitle, longDesc, goal, deadline, seed)
        .accounts({
          creator,
          campaign: pda,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      expect.fail("Should have thrown TextTooLong");
    } catch (e: any) {
      expect(e.error.errorMessage).to.include("Text too long");
    }
  });

  it("contribute: happy path updates total_raised", async function () {
    this.timeout(TEST_TIMEOUT_MS);

    const seed = new BN(Date.now() + 4);
    const [pda] = deriveCampaignPda(creator, seed);
    const goal = new BN(0.15 * LAMPORTS_PER_SOL);
    const deadline = new BN(nowUnix() + 30);

    await program.methods
      .initializeCampaign("ok", "ok", goal, deadline, seed)
      .accounts({ creator, campaign: pda, systemProgram: SystemProgram.programId })
      .rpc();

    const contributor = Keypair.generate();
    await airdrop(contributor.publicKey, 2);

    const amount = new BN(0.05 * LAMPORTS_PER_SOL);

    await program.methods
      .contribute(amount)
      .accounts({
        contributor: contributor.publicKey,
        campaign: pda,
        systemProgram: SystemProgram.programId,
      })
      .signers([contributor])
      .rpc();

    const c = await program.account.campaign.fetch(pda);
    expect(c.totalRaised.toString()).eq(amount.toString());
  });

  it("contribute: rejects zero amount", async function () {
    this.timeout(TEST_TIMEOUT_MS);

    const seed = new BN(Date.now() + 5);
    const [pda] = deriveCampaignPda(creator, seed);
    const goal = new BN(1);
    const deadline = new BN(nowUnix() + 20);

    await program.methods
      .initializeCampaign("ok", "ok", goal, deadline, seed)
      .accounts({ creator, campaign: pda, systemProgram: SystemProgram.programId })
      .rpc();

    const contributor = Keypair.generate();
    await airdrop(contributor.publicKey, 1);

    try {
      await program.methods
        .contribute(new BN(0))
        .accounts({
          contributor: contributor.publicKey,
          campaign: pda,
          systemProgram: SystemProgram.programId,
        })
        .signers([contributor])
        .rpc();
      expect.fail("Should have thrown InvalidAmount");
    } catch (e: any) {
      expect(e.error.errorMessage).to.include("Invalid amount");
    }
  });

  it("contribute: rejects after deadline (CampaignEnded)", async function () {
    this.timeout(TEST_TIMEOUT_MS);

    const seed = new BN(Date.now() + 6);
    const [pda] = deriveCampaignPda(creator, seed);
    const goal = new BN(1);
    const deadline = new BN(nowUnix() + 2); // very soon

    await program.methods
      .initializeCampaign("ok", "ok", goal, deadline, seed)
      .accounts({ creator, campaign: pda, systemProgram: SystemProgram.programId })
      .rpc();

    const contributor = Keypair.generate();
    await airdrop(contributor.publicKey, 1);

    await sleep(3000); // wait so now > deadline

    try {
      await program.methods
        .contribute(new BN(1))
        .accounts({
          contributor: contributor.publicKey,
          campaign: pda,
          systemProgram: SystemProgram.programId,
        })
        .signers([contributor])
        .rpc();
      expect.fail("Should have thrown CampaignEnded");
    } catch (e: any) {
      expect(e.error.errorMessage).to.include("Campaign already ended");
    }
  });

  it("withdraw: rejects TooEarlyToWithdraw (deadline not reached)", async function () {
    this.timeout(TEST_TIMEOUT_MS);

    const seed = new BN(Date.now() + 7);
    const [pda] = deriveCampaignPda(creator, seed);
    const goal = new BN(0.05 * LAMPORTS_PER_SOL);
    const deadline = new BN(nowUnix() + 20);

    await program.methods
      .initializeCampaign("ok", "ok", goal, deadline, seed)
      .accounts({ creator, campaign: pda, systemProgram: SystemProgram.programId })
      .rpc();

    // hit the goal
    const contributor = Keypair.generate();
    await airdrop(contributor.publicKey, 1);
    await program.methods
      .contribute(goal)
      .accounts({
        contributor: contributor.publicKey,
        campaign: pda,
        systemProgram: SystemProgram.programId,
      })
      .signers([contributor])
      .rpc();

    // try withdrawing before deadline
    try {
      await program.methods
        .withdraw()
        .accounts({
          creator,
          campaign: pda,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      expect.fail("Should have thrown TooEarlyToWithdraw");
    } catch (e: any) {
      expect(e.error.errorMessage).to.include("Too early to withdraw");
    }
  });

  it("withdraw: rejects GoalNotReached (after deadline but below goal)", async function () {
    this.timeout(TEST_TIMEOUT_MS);

    const seed = new BN(Date.now() + 8);
    const [pda] = deriveCampaignPda(creator, seed);
    const goal = new BN(0.2 * LAMPORTS_PER_SOL);
    const deadline = new BN(nowUnix() + 2);

    await program.methods
      .initializeCampaign("ok", "ok", goal, deadline, seed)
      .accounts({ creator, campaign: pda, systemProgram: SystemProgram.programId })
      .rpc();

    // contribute less than goal
    const contributor = Keypair.generate();
    await airdrop(contributor.publicKey, 1);
    await program.methods
      .contribute(new BN(0.05 * LAMPORTS_PER_SOL))
      .accounts({
        contributor: contributor.publicKey,
        campaign: pda,
        systemProgram: SystemProgram.programId,
      })
      .signers([contributor])
      .rpc();

    await sleep(3000); // after deadline

    try {
      await program.methods
        .withdraw()
        .accounts({
          creator,
          campaign: pda,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      expect.fail("Should have thrown GoalNotReached");
    } catch (e: any) {
      expect(e.error.errorMessage).to.include("Funding goal not reached");
    }
  });

  it("withdraw: rejects Unauthorized when called by non-creator", async function () {
    this.timeout(TEST_TIMEOUT_MS);

    const seed = new BN(Date.now() + 9);
    const [pda] = deriveCampaignPda(creator, seed);
    const goal = new BN(1_000_000); // small
    const deadline = new BN(nowUnix() + 2);

    await program.methods
      .initializeCampaign("ok", "ok", goal, deadline, seed)
      .accounts({ creator, campaign: pda, systemProgram: SystemProgram.programId })
      .rpc();

    const contributor = Keypair.generate();
    await airdrop(contributor.publicKey, 1);
    await program.methods
      .contribute(goal)
      .accounts({
        contributor: contributor.publicKey,
        campaign: pda,
        systemProgram: SystemProgram.programId,
      })
      .signers([contributor])
      .rpc();

    await sleep(3000);

    const notCreator = Keypair.generate();
    await airdrop(notCreator.publicKey, 1);

    try {
      await program.methods
        .withdraw()
        .accounts({
          creator: notCreator.publicKey, // wrong signer
          campaign: pda,
          systemProgram: SystemProgram.programId,
        })
        .signers([notCreator])
        .rpc();
      expect.fail("Should have thrown Unauthorized");
    } catch (e: any) {
      expect(e.error.errorMessage).to.include("Only creator can do this");
    }
  });

  it("withdraw: happy path sends only 'excess' and flags AlreadyWithdrawn on second call", async function () {
    this.timeout(TEST_TIMEOUT_MS);

    // Create a fresh campaign, reach goal, wait for deadline, withdraw
    const seed = new BN(Date.now() + 10);
    const [pda] = deriveCampaignPda(creator, seed);
    const goal = new BN(0.11 * LAMPORTS_PER_SOL);
    const deadline = new BN(nowUnix() + 2);

    await program.methods
      .initializeCampaign("ok", "ok", goal, deadline, seed)
      .accounts({ creator, campaign: pda, systemProgram: SystemProgram.programId })
      .rpc();

    const contributor = Keypair.generate();
    await airdrop(contributor.publicKey, 1.5);

    await program.methods
      .contribute(goal)
      .accounts({
        contributor: contributor.publicKey,
        campaign: pda,
        systemProgram: SystemProgram.programId,
      })
      .signers([contributor])
      .rpc();

    await sleep(3000); // ensure past deadline

    // Withdraw
    await program.methods
      .withdraw()
      .accounts({
        creator,
        campaign: pda,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    // After withdraw, campaign account should hold (≈) rent-exempt minimum
    const rentMin = await provider.connection.getMinimumBalanceForRentExemption(
      CAMPAIGN_SPACE
    );
    const info = await provider.connection.getAccountInfo(pda);
    expect(info).to.not.be.null;
    expect(info!.lamports).to.eq(rentMin);

    const c = await program.account.campaign.fetch(pda);
    expect(c.isWithdrawn).eq(true);

    // Second withdraw should fail with AlreadyWithdrawn
    try {
      await program.methods
        .withdraw()
        .accounts({
          creator,
          campaign: pda,
          systemProgram: SystemProgram.programId,
        })
        .rpc();
      expect.fail("Should have thrown AlreadyWithdrawn");
    } catch (e: any) {
      expect(e.error.errorMessage).to.include("Already withdrawn");
    }
  });

  // Note: "NothingToWithdraw" is practically unreachable with the current
  // state machine because withdraw also checks goal has been reached,
  // which implies there is some excess above rent. If logic changes,
  // add a test where total_raised >= goal but (lamports == rent) to hit it.
});
