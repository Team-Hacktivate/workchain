# WorkChain

**The Global Talent, Creator & Onchain Financial OS** — live on **Base Sepolia** (`chainId: 84532`).

**Live App:** https://www.useworkchain.online

WorkChain brings hiring, private skill verification, upfront escrow payments, creator monetization, early invoice cash-out, and guardrail-enforced AI operations into one unified Web3 workspace for developers, designers, writers, consultants, online therapists, artists, creators, clients, and investors.

---

## Key Features

### 1. Seedless Onboarding & Sponsored Gas
- **Email, Google, or Wallet Sign-In** powered by Privy embedded wallets (no seed phrases required).
- **Automatic Starter Gas** on Base Sepolia and a **one-time 1,000 MockUSDC starter drop** (enforced across sessions via Upstash Redis).

### 2. CV-Backed AI Skill Vetting & Portable Badges (`ZKCredentialVerifier.sol`)
- Workers select a profession track, answer domain questions, and upload their CV/Resume (PDF, image, or text) as proof.
- Gemini AI evaluates the submission and issues a **Bronze (Tier 1)**, **Silver (Tier 2)**, or **Gold (Tier 3)** credential commitment verified onchain without exposing raw PII or CV contents.
- Clients can verify any worker's onchain skill tiers on **Verify Talent** before hiring.

### 3. Open Jobs Marketplace, Upfront Escrow & IPFS Deliverables (`WorkPayRouter.sol`)
- **Post Open Jobs**: Clients post jobs for free; USDC only locks when hiring a selected applicant.
- **Upfront Milestone Escrow**: 100% of milestone USDC locks in `WorkPayRouter` before work starts.
- **IPFS Proof & Deliverables**: Workers attach files or links pinned to Pinata IPFS (`ipfs://...`), rendered as clickable verification links on Client and Admin cards.
- **Live 8-Second Auto-Sync**: Workspaces stay synchronized automatically across Client, Worker, and Admin views.

### 4. Milestone Chatbox with Media Sharing & 3-Way Dispute Arbitration
- Built-in per-milestone chatbox connecting **Client**, **Worker**, and (when disputed) **Admin/Moderator**.
- Supports inline **image previews and file attachments** pinned to Pinata IPFS.
- Protected **Admin / Moderator Console** (`ADMIN_EMAIL` gated) for dispute resolution (`Release to Worker` / `Refund Client`), user moderation (**Flag / Ban / Unban**), and tier score management.

### 5. Shareable Creator Pages & Zero-Cut Fan Support
- Every creator gets a public shareable support page at `/creator/<0xAddress>` with customizable display name, bio, and default tip amount.
- Displays live **Total Support Received** and **Recent Supporters** (merging Base Sepolia `PaymentReceipt` logs with persisted Redis records).
- Supports one-time USDC tips and recurring subscriptions with **zero platform cut**.

### 6. Early Cash-Out & Investor Advances (`InvoiceRWAPool.sol`)
- Workers and creators can tokenize upcoming client invoices or royalty streams to receive **85% upfront** today, with **15% held in a first-loss safety reserve**.
- Verified skill tiers directly reduce advance fee rates (**Gold 4%**, **Silver 6%**, **Bronze 8%**, **Unverified 12%**).
- Any third-party investor or client can fund listed advances under **Fund Advances** to earn yield upon repayment (with default reserve recovery and tier slashing if a payer defaults past maturity).

### 7. Guardrail-Enforced AI Ops Assistant (`AgentGuardrailVault.sol`)
- Deposit USDC into a personal onchain vault with hard smart-contract limits: **Max Per Tx**, **Daily Limit**, **Approval Threshold**, and **Allowlisted Vendors**.
- Instruct the agent in plain English (e.g., *"Pay $25 USDC to Figma"*); amounts above threshold pause automatically in **Pending Approvals** until manually approved.

### 8. Branded Transactional Emails
- Sends branded HTML + plain-text emails from `noreply@useworkchain.online` (via Resend or Gmail SMTP fallback) for one-time signup welcome, job applications, hires, deliverable submissions, payouts, tips, chat messages, and disputes.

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
├── contracts/                   # Hardhat + Solidity 0.8.28 (OpenZeppelin v5)
│   ├── contracts/
│   │   ├── MockUSDC.sol
│   │   ├── ZKCredentialVerifier.sol
│   │   ├── WorkPayRouter.sol
│   │   ├── InvoiceRWAPool.sol
│   │   └── AgentGuardrailVault.sol
│   ├── test/WorkChain.test.js
│   └── scripts/deploy.js
└── frontend/                    # Next.js 15 + TypeScript + Tailwind CSS + Viem + Privy
    └── src/
        ├── app/
        │   ├── page.tsx                 # Landing page
        │   ├── app/page.tsx             # Main WorkChain workspace
        │   ├── creator/[address]/       # Public shareable Creator Support Page
        │   └── api/                     # admin, agent, chat, creator, demo-actor, faucet, ipfs, jobs, notify, vet
        └── components/
            ├── WorkChainApp.tsx
            └── CreatorPageClient.tsx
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
Running `deploy:sepolia` writes deployed contract addresses to `frontend/src/contracts/addresses.json`.

### 2. Frontend
```bash
cd frontend
cp .env.example .env
# Fill in DEPLOYER_PRIVATE_KEY, GEMINI_API_KEY, PRIVY_APP_ID, PRIVY_APP_SECRET,
# PINATA_JWT, UPSTASH_REDIS_REST_URL/TOKEN, RESEND_API_KEY, ADMIN_EMAIL
npm install
npm run dev
```
Open `http://localhost:3000`.
