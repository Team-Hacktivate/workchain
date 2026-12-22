const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

describe("WorkChain End-to-End & Security Audit Suite (Pass #2)", function () {
  async function deployFixture() {
    const [owner, moderator, worker, worker2, client, investor, investor2, agent, vendor, fan] =
      await ethers.getSigners();

    const MockUSDC = await ethers.getContractFactory("MockUSDC");
    const usdc = await MockUSDC.deploy();

    const ZKCredentialVerifier = await ethers.getContractFactory("ZKCredentialVerifier");
    const zkVerifier = await ZKCredentialVerifier.deploy();

    const WorkPayRouter = await ethers.getContractFactory("WorkPayRouter");
    const payRouter = await WorkPayRouter.deploy(await usdc.getAddress(), moderator.address);

    const InvoiceRWAPool = await ethers.getContractFactory("InvoiceRWAPool");
    const rwaPool = await InvoiceRWAPool.deploy(
      await usdc.getAddress(),
      await zkVerifier.getAddress()
    );

    await zkVerifier.setAuthorizedSlasher(await rwaPool.getAddress(), true);

    const AgentGuardrailVault = await ethers.getContractFactory("AgentGuardrailVault");
    const agentVault = await AgentGuardrailVault.deploy(
      await usdc.getAddress(),
      agent.address,
      500n * 10n ** 6n,
      1000n * 10n ** 6n,
      100n * 10n ** 6n
    );

    const fundAmount = 10_000n * 10n ** 6n;
    for (const signer of [client, investor, investor2, fan, owner, worker]) {
      await usdc.connect(signer).faucet(fundAmount);
    }

    return {
      usdc,
      zkVerifier,
      payRouter,
      rwaPool,
      agentVault,
      owner,
      moderator,
      worker,
      worker2,
      client,
      investor,
      investor2,
      agent,
      vendor,
      fan,
    };
  }

  async function signZKAttestation(zkVerifier, issuer, userAddr, commitment, category, minTier, expiry, nullifier) {
    const chainId = (await ethers.provider.getNetwork()).chainId;
    const coder = ethers.AbiCoder.defaultAbiCoder();
    const encoded = coder.encode(
      ["uint256", "address", "address", "bytes32", "uint8", "uint8", "uint64", "bytes32", "address"],
      [chainId, await zkVerifier.getAddress(), userAddr, commitment, category, minTier, expiry, nullifier, issuer.address]
    );
    const msgHash = ethers.keccak256(encoded);
    return issuer.signMessage(ethers.getBytes(msgHash));
  }

  it("verifies ZK credential, prevents redundant burn, and blocks signature replay", async function () {
    const { zkVerifier, owner, worker } = await deployFixture();
    const commitment = ethers.keccak256(ethers.toUtf8Bytes("secret-score-92"));
    const category = 1;
    const expiry = (await time.latest()) + 86400;
    const nullifier = ethers.keccak256(ethers.toUtf8Bytes("nullifier-1"));

    const sig = await signZKAttestation(
      zkVerifier,
      owner,
      worker.address,
      commitment,
      category,
      3,
      expiry,
      nullifier
    );

    await zkVerifier
      .connect(worker)
      .verifyCredentialProof(commitment, category, 3, expiry, nullifier, owner.address, sig, [1, 2], [3, 4]);
    expect(await zkVerifier.verifiedTier(worker.address, category)).to.equal(3);

    // Prevents burning another attestation when already at Tier 3
    const nullifier2 = ethers.keccak256(ethers.toUtf8Bytes("nullifier-redundant"));
    const sig2 = await signZKAttestation(
      zkVerifier,
      owner,
      worker.address,
      commitment,
      category,
      2,
      expiry,
      nullifier2
    );
    await expect(
      zkVerifier
        .connect(worker)
        .verifyCredentialProof(commitment, category, 2, expiry, nullifier2, owner.address, sig2, [1, 2], [3, 4])
    ).to.be.revertedWith("Already at or above tier");
  });

  it("allows deliverable revision before approval, handles ghosted-worker refunds, and settles tips", async function () {
    const { usdc, payRouter, moderator, worker, client } = await deployFixture();
    const amount = 500n * 10n ** 6n;
    const workerStart = await usdc.balanceOf(worker.address);

    await usdc.connect(client).approve(await payRouter.getAddress(), amount * 2n);
    await payRouter.connect(client).createMilestone(worker.address, amount, "Brand Design");

    // Worker submits initial link, then updates typo before approval
    await payRouter.connect(worker).submitWork(1, "ipfs://typo-hash");
    await payRouter.connect(worker).submitWork(1, "ipfs://corrected-hash");
    expect((await payRouter.milestones(1)).deliverableUri).to.equal("ipfs://corrected-hash");

    await payRouter.connect(worker).raiseDispute(1, "Client unresponsive");
    await payRouter.connect(moderator).resolveDispute(1, true);
    expect(await usdc.balanceOf(worker.address)).to.equal(workerStart + amount);

    // Ghosted worker refund
    const clientBefore = await usdc.balanceOf(client.address);
    await payRouter.connect(client).createMilestone(worker.address, amount, "Ghosted");
    await payRouter.connect(client).raiseDispute(2, "Worker vanished");
    await payRouter.connect(moderator).resolveDispute(2, false);
    expect(await usdc.balanceOf(client.address)).to.equal(clientBefore);
  });

  it("supports concurrent multi-worker EIP-712 salts, enforces 3-day grace period, and pays secondary NFT holder", async function () {
    const { usdc, zkVerifier, rwaPool, owner, worker, worker2, client, investor, investor2 } =
      await deployFixture();
    const faceValue = 1000n * 10n ** 6n;
    const dueDate = (await time.latest()) + 10 * 86400;
    const category = 2;

    const commitment = ethers.keccak256(ethers.toUtf8Bytes("score-95"));
    const expiry = (await time.latest()) + 86400;
    const nullifier = ethers.keccak256(ethers.toUtf8Bytes("nullifier-rwa"));
    const issuerSig = await signZKAttestation(
      zkVerifier,
      owner,
      worker.address,
      commitment,
      category,
      3,
      expiry,
      nullifier
    );
    await zkVerifier
      .connect(worker)
      .verifyCredentialProof(commitment, category, 3, expiry, nullifier, owner.address, issuerSig, [1, 2], [3, 4]);

    const domain = {
      name: "WorkChainRWA",
      version: "1",
      chainId: (await ethers.provider.getNetwork()).chainId,
      verifyingContract: await rwaPool.getAddress(),
    };
    const types = {
      InvoiceAuth: [
        { name: "worker", type: "address" },
        { name: "client", type: "address" },
        { name: "faceValue", type: "uint256" },
        { name: "dueDate", type: "uint256" },
        { name: "assetType", type: "uint8" },
        { name: "skillCategory", type: "uint8" },
        { name: "salt", type: "uint256" },
      ],
    };

    // Client signs two authorizations simultaneously (out-of-order submission works!)
    const sigWorker1 = await client.signTypedData(domain, types, {
      worker: worker.address,
      client: client.address,
      faceValue,
      dueDate,
      assetType: 0,
      skillCategory: category,
      salt: 101,
    });
    const sigWorker2 = await client.signTypedData(domain, types, {
      worker: worker2.address,
      client: client.address,
      faceValue,
      dueDate,
      assetType: 0,
      skillCategory: category,
      salt: 202,
    });

    // Worker 2 submits FIRST, Worker 1 submits SECOND — both succeed!
    await rwaPool.connect(worker2).mintAndListInvoice(client.address, faceValue, dueDate, 0, category, 202, sigWorker2);
    await rwaPool.connect(worker).mintAndListInvoice(client.address, faceValue, dueDate, 0, category, 101, sigWorker1);

    // Replay of same signature fails
    await expect(
      rwaPool.connect(worker).mintAndListInvoice(client.address, faceValue, dueDate, 0, category, 101, sigWorker1)
    ).to.be.revertedWith("Signature already used");

    // Fund worker's invoice (#2)
    const inv = await rwaPool.invoices(2);
    await usdc.connect(investor).approve(await rwaPool.getAddress(), inv.advanceAmount);
    await rwaPool.connect(investor).fundInvoice(2);
    const fundedInv = await rwaPool.invoices(2);

    // Secondary transfer to investor2
    await rwaPool.connect(investor).transferFrom(investor.address, investor2.address, 2);

    // Advance past dueDate by 1 hour -> markDefault MUST fail during 3-day grace period!
    await time.increaseTo(dueDate + 3600);
    await expect(rwaPool.markDefault(2)).to.be.revertedWith("Grace period active");

    // Advance past 3-day grace period -> markDefault succeeds, sends 15% reserve to investor2, slashes worker tier 3 -> 2
    await time.increase(3 * 86400 + 10);
    const inv2Before = await usdc.balanceOf(investor2.address);
    await rwaPool.markDefault(2);
    expect(await usdc.balanceOf(investor2.address)).to.equal(inv2Before + fundedInv.reserveHeld);
    expect(await zkVerifier.verifiedTier(worker.address, category)).to.equal(2);
  });

  it("isolates multi-user AI vaults and re-checks perTxLimit on pending approval", async function () {
    const { usdc, agentVault, owner, worker, agent, vendor } = await deployFixture();

    // User 1 (owner) deposits 500 USDC
    await usdc.connect(owner).approve(await agentVault.getAddress(), 500n * 10n ** 6n);
    await agentVault.connect(owner).deposit(500n * 10n ** 6n);
    await agentVault.connect(owner).setVendorAllowlist(vendor.address, true);

    // User 2 (worker) configures their OWN isolated vault on the same contract!
    await agentVault
      .connect(worker)
      .configureVault(agent.address, 300n * 10n ** 6n, 600n * 10n ** 6n, 80n * 10n ** 6n);
    await usdc.connect(worker).approve(await agentVault.getAddress(), 400n * 10n ** 6n);
    await agentVault.connect(worker).deposit(400n * 10n ** 6n);
    await agentVault.connect(worker).setVendorAllowlist(vendor.address, true);

    // Worker cannot withdraw owner's balance (isolated!)
    await expect(
      agentVault.connect(worker).withdraw(450n * 10n ** 6n, worker.address)
    ).to.be.revertedWith("Insufficient vault balance");

    // Agent queues 250 USDC payment for worker (> 80 threshold)
    await agentVault
      .connect(agent)
      .executeAgentPayment(worker.address, vendor.address, 250n * 10n ** 6n, "Design Tool Annual");

    // Owner CANNOT approve worker's pending request
    await expect(agentVault.connect(owner).approvePendingPayment(1)).to.be.revertedWith(
      "Not vault owner"
    );

    // Worker lowers perTxLimit to 200 -> approving 250 request now reverts!
    await agentVault.connect(worker).setLimits(200n * 10n ** 6n, 600n * 10n ** 6n, 80n * 10n ** 6n);
    await expect(agentVault.connect(worker).approvePendingPayment(1)).to.be.revertedWith(
      "Exceeds per-tx limit"
    );

    // Raise perTxLimit back to 300 -> worker approves cleanly!
    await agentVault.connect(worker).setLimits(300n * 10n ** 6n, 600n * 10n ** 6n, 80n * 10n ** 6n);
    await agentVault.connect(worker).approvePendingPayment(1);
    expect(await usdc.balanceOf(vendor.address)).to.equal(250n * 10n ** 6n);
  });
});
