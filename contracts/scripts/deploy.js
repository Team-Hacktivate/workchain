const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { ethers } = hre;

async function main() {
  const signers = await ethers.getSigners();
  if (!signers.length) {
    throw new Error("No deployer signer configured. Check DEPLOYER_PRIVATE_KEY length (64 hex chars).");
  }
  const [deployer] = signers;
  const net = await ethers.provider.getNetwork();
  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(
    `Deploying WorkChain contracts to ${hre.network.name} (chainId ${net.chainId})`
  );
  console.log(`Deployer: ${deployer.address} | Balance: ${ethers.formatEther(balance)} ETH`);

  if (balance === 0n) {
    throw new Error(
      `Deployer ${deployer.address} has 0 Base Sepolia ETH. Fund it via a Base Sepolia faucet first.`
    );
  }

  const MockUSDC = await ethers.getContractFactory("MockUSDC");
  const usdc = await MockUSDC.deploy();
  await usdc.waitForDeployment();
  console.log("MockUSDC:", await usdc.getAddress());

  const ZKCredentialVerifier = await ethers.getContractFactory("ZKCredentialVerifier");
  const zkVerifier = await ZKCredentialVerifier.deploy();
  await zkVerifier.waitForDeployment();
  console.log("ZKCredentialVerifier:", await zkVerifier.getAddress());

  const WorkPayRouter = await ethers.getContractFactory("WorkPayRouter");
  const payRouter = await WorkPayRouter.deploy(await usdc.getAddress(), deployer.address);
  await payRouter.waitForDeployment();
  console.log("WorkPayRouter:", await payRouter.getAddress());

  const InvoiceRWAPool = await ethers.getContractFactory("InvoiceRWAPool");
  const rwaPool = await InvoiceRWAPool.deploy(
    await usdc.getAddress(),
    await zkVerifier.getAddress()
  );
  await rwaPool.waitForDeployment();
  console.log("InvoiceRWAPool:", await rwaPool.getAddress());

  const slashTx = await zkVerifier.setAuthorizedSlasher(await rwaPool.getAddress(), true);
  await slashTx.wait();
  console.log("Authorized InvoiceRWAPool as ZK slasher");

  const AgentGuardrailVault = await ethers.getContractFactory("AgentGuardrailVault");
  const agentVault = await AgentGuardrailVault.deploy(
    await usdc.getAddress(),
    deployer.address,
    500n * 10n ** 6n,
    1000n * 10n ** 6n,
    100n * 10n ** 6n
  );
  await agentVault.waitForDeployment();
  console.log("AgentGuardrailVault:", await agentVault.getAddress());

  const addresses = {
    network: hre.network.name,
    chainId: Number(net.chainId),
    deployer: deployer.address,
    MockUSDC: await usdc.getAddress(),
    ZKCredentialVerifier: await zkVerifier.getAddress(),
    WorkPayRouter: await payRouter.getAddress(),
    InvoiceRWAPool: await rwaPool.getAddress(),
    AgentGuardrailVault: await agentVault.getAddress(),
  };

  const outDir = path.join(__dirname, "../../frontend/src/contracts");
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "addresses.json"), JSON.stringify(addresses, null, 2));
  console.log("Saved deployed addresses to frontend/src/contracts/addresses.json");
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
