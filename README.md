# WorkChain

**The AI-Vetted Global Talent, Creator & Financial OS** — built on **Base Sepolia** for **ChainShift 2026: Web3 Hackathon (PS-06 Open Track)**.

WorkChain unifies all five core Web3 primitives into one end-to-end platform for anyone earning online (developers, designers, therapists, tutors, writers, consultants, artists, and creators):

1. **Seedless Onboarding (`ERC-4337`)**: Email sign-up with embedded smart accounts and gas-sponsored transactions (< 60s to first action).
2. **AI Vetting & Portable ZK Credentials (`ZKCredentialVerifier.sol`)**: Trusted issuer signs off-chain score; user generates a client-side ZK proof (`tier >= threshold`) verified onchain against the Issuer Registry without exposing raw PII.
3. **Upfront Milestone Escrow, Moderator Arbitration & Creator Tips (`WorkPayRouter.sol`)**: Clients lock milestone USDC upfront before work starts; if a client stalls approval, a moderator verifies deliverables and releases funds. Also supports direct gasless fan tips and subscriptions.
4. **Invoice & Royalty RWA Pool (`InvoiceRWAPool.sol`)**: Tokenizes EIP-712 client-authorized invoices, retainers, and future creator royalties with ZK-tiered discount pricing and a **15% first-loss reserve buffer**. *(Note: Testnet demo uses clearly labeled simulated invoices and repayments.)*
5. **AI Ops Agent Vault (`AgentGuardrailVault.sol`)**: Autonomous agent wallet enforcing vendor allowlists, per-tx/daily spending caps, and a human-in-the-loop approval queue above threshold.

---

## Live Base Sepolia Deployments (`chainId: 84532`)

| Contract | Address | Explorer |
| :--- | :--- | :--- |
| `MockUSDC` | `0x5972a42B05a60c4681a361ebC876628EA2fE7766` | https://sepolia.basescan.org/address/0x5972a42B05a60c4681a361ebC876628EA2fE7766 |
| `ZKCredentialVerifier` | `0xB2592f15C5b791C5ECF5a0735Ad6fB5F5D096605` | https://sepolia.basescan.org/address/0xB2592f15C5b791C5ECF5a0735Ad6fB5F5D096605 |
| `WorkPayRouter` | `0xDB92a74eD16123018b084f92BaB836e0e490f600` | https://sepolia.basescan.org/address/0xDB92a74eD16123018b084f92BaB836e0e490f600 |
| `InvoiceRWAPool` | `0xa54Ced69D00D0770A43C4ae43E803eBE68cf9D73` | https://sepolia.basescan.org/address/0xa54Ced69D00D0770A43C4ae43E803eBE68cf9D73 |
| `AgentGuardrailVault` | `0xDe314507040f98F950718001102F7406e82a06e4` | https://sepolia.basescan.org/address/0xDe314507040f98F950718001102F7406e82a06e4 |

---

## Project Structure

```text
workchain/
├── contracts/   # Hardhat + Solidity 0.8.28 (OpenZeppelin v5)
│   ├── contracts/
│   │   ├── MockUSDC.sol
│   │   ├── ZKCredentialVerifier.sol
│   │   ├── WorkPayRouter.sol
│   │   ├── InvoiceRWAPool.sol
│   │   └── AgentGuardrailVault.sol
│   ├── test/WorkChain.test.js
│   └── scripts/deploy.js
└── frontend/    # Next.js 15 + TypeScript + Tailwind CSS
```

---

## Quick Start

### 1. Smart Contracts (Compile, Test & Deploy to Base Sepolia)
```bash
cd contracts
npm install
npx hardhat test
```
To deploy to Base Sepolia:
```bash
cp .env.example .env
# Add your testnet DEPLOYER_PRIVATE_KEY (funded with Base Sepolia ETH)
npm run deploy:sepolia
```
Running `deploy:sepolia` automatically writes deployed contract addresses to `frontend/src/contracts/addresses.json`.

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:3000`.
