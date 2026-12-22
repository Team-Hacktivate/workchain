export const BASE_SEPOLIA_CHAIN_ID = 84532;
export const BASE_SEPOLIA_RPC = "https://sepolia.base.org";
export const BASESCAN_TX_URL = "https://sepolia.basescan.org/tx/";
export const BASESCAN_ADDR_URL = "https://sepolia.basescan.org/address/";

export const MOCK_USDC_ABI = [
  {
    type: "function",
    name: "faucet",
    inputs: [{ name: "amount", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "balanceOf",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "allowance",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "approve",
    inputs: [
      { name: "spender", type: "address" },
      { name: "value", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "transfer",
    inputs: [
      { name: "to", type: "address" },
      { name: "value", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "nonpayable",
  },
] as const;

export const WORK_PAY_ROUTER_ABI = [
  {
    type: "function",
    name: "nextMilestoneId",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "milestones",
    inputs: [{ name: "", type: "uint256" }],
    outputs: [
      { name: "client", type: "address" },
      { name: "worker", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "title", type: "string" },
      { name: "deliverableUri", type: "string" },
      { name: "status", type: "uint8" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "createMilestone",
    inputs: [
      { name: "worker", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "title", type: "string" },
    ],
    outputs: [{ name: "id", type: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "cancelFundedMilestone",
    inputs: [{ name: "id", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "submitWork",
    inputs: [
      { name: "id", type: "uint256" },
      { name: "deliverableUri", type: "string" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "approveAndRelease",
    inputs: [{ name: "id", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "raiseDispute",
    inputs: [
      { name: "id", type: "uint256" },
      { name: "reason", type: "string" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "resolveDispute",
    inputs: [
      { name: "id", type: "uint256" },
      { name: "releaseToWorker", type: "bool" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "sendTip",
    inputs: [
      { name: "recipient", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "memo", type: "string" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "subscribe",
    inputs: [
      { name: "creator", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "tierName", type: "string" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "event",
    name: "PaymentReceipt",
    inputs: [
      { name: "payer", type: "address", indexed: true },
      { name: "recipient", type: "address", indexed: true },
      { name: "amount", type: "uint256", indexed: false },
      { name: "paymentType", type: "string", indexed: false },
      { name: "memo", type: "string", indexed: false },
      { name: "timestamp", type: "uint256", indexed: false },
    ],
  },
] as const;

export const ZK_VERIFIER_ABI = [
  {
    type: "function",
    name: "verifyCredentialProof",
    inputs: [
      { name: "commitment", type: "bytes32" },
      { name: "category", type: "uint8" },
      { name: "minTier", type: "uint8" },
      { name: "expiry", type: "uint64" },
      { name: "nullifier", type: "bytes32" },
      { name: "issuer", type: "address" },
      { name: "issuerSig", type: "bytes" },
      { name: "proofA", type: "uint256[2]" },
      { name: "proofB", type: "uint256[2]" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "verifiedTier",
    inputs: [
      { name: "user", type: "address" },
      { name: "category", type: "uint8" },
    ],
    outputs: [{ name: "", type: "uint8" }],
    stateMutability: "view",
  },
] as const;

export const INVOICE_RWA_POOL_ABI = [
  {
    type: "function",
    name: "nextInvoiceId",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getDiscountBps",
    inputs: [
      { name: "worker", type: "address" },
      { name: "category", type: "uint8" },
    ],
    outputs: [{ name: "", type: "uint16" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "invoices",
    inputs: [{ name: "", type: "uint256" }],
    outputs: [
      { name: "worker", type: "address" },
      { name: "client", type: "address" },
      { name: "investor", type: "address" },
      { name: "faceValue", type: "uint256" },
      { name: "advanceAmount", type: "uint256" },
      { name: "reserveHeld", type: "uint256" },
      { name: "dueDate", type: "uint256" },
      { name: "discountBps", type: "uint16" },
      { name: "assetType", type: "uint8" },
      { name: "skillCategory", type: "uint8" },
      { name: "status", type: "uint8" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "mintAndListInvoice",
    inputs: [
      { name: "client", type: "address" },
      { name: "faceValue", type: "uint256" },
      { name: "dueDate", type: "uint256" },
      { name: "assetType", type: "uint8" },
      { name: "skillCategory", type: "uint8" },
      { name: "salt", type: "uint256" },
      { name: "clientSig", type: "bytes" },
    ],
    outputs: [{ name: "id", type: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "cancelInvoice",
    inputs: [{ name: "id", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "fundInvoice",
    inputs: [{ name: "id", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "repayInvoice",
    inputs: [{ name: "id", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "markDefault",
    inputs: [{ name: "id", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
] as const;

export const AGENT_VAULT_ABI = [
  {
    type: "function",
    name: "nextRequestId",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "vaults",
    inputs: [{ name: "", type: "address" }],
    outputs: [
      { name: "agent", type: "address" },
      { name: "balance", type: "uint256" },
      { name: "perTxLimit", type: "uint256" },
      { name: "dailyLimit", type: "uint256" },
      { name: "approvalThreshold", type: "uint256" },
      { name: "dailySpent", type: "uint256" },
      { name: "lastResetTimestamp", type: "uint256" },
      { name: "openPendingCount", type: "uint256" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "allowlistedVendors",
    inputs: [
      { name: "", type: "address" },
      { name: "", type: "address" },
    ],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "pendingRequests",
    inputs: [{ name: "", type: "uint256" }],
    outputs: [
      { name: "vaultOwner", type: "address" },
      { name: "vendor", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "purpose", type: "string" },
      { name: "status", type: "uint8" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "configureVault",
    inputs: [
      { name: "_agent", type: "address" },
      { name: "_perTxLimit", type: "uint256" },
      { name: "_dailyLimit", type: "uint256" },
      { name: "_approvalThreshold", type: "uint256" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "deposit",
    inputs: [{ name: "amount", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "depositFor",
    inputs: [
      { name: "vaultOwner", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "withdraw",
    inputs: [
      { name: "amount", type: "uint256" },
      { name: "to", type: "address" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "setVendorAllowlist",
    inputs: [
      { name: "vendor", type: "address" },
      { name: "allowed", type: "bool" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "executeAgentPayment",
    inputs: [
      { name: "vaultOwner", type: "address" },
      { name: "vendor", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "purpose", type: "string" },
    ],
    outputs: [
      { name: "executedImmediately", type: "bool" },
      { name: "requestId", type: "uint256" },
    ],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "pauseAgent",
    inputs: [],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "approvePendingPayment",
    inputs: [{ name: "requestId", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "rejectPendingPayment",
    inputs: [{ name: "requestId", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "event",
    name: "AgentPaymentExecuted",
    inputs: [
      { name: "vaultOwner", type: "address", indexed: true },
      { name: "vendor", type: "address", indexed: true },
      { name: "amount", type: "uint256", indexed: false },
      { name: "purpose", type: "string", indexed: false },
      { name: "timestamp", type: "uint256", indexed: false },
    ],
  },
] as const;
