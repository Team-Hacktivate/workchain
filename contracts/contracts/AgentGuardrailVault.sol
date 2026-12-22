// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/**
 * @title AgentGuardrailVault
 * @notice Multi-user AI Ops Agent vault with isolated per-user balances, allowlists, spending caps, and human-approval queue.
 */
contract AgentGuardrailVault is ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant MAX_OPEN_PENDING = 20;

    enum RequestStatus {
        Pending,
        Approved,
        Rejected
    }

    struct VaultConfig {
        address agent;
        uint256 balance;
        uint256 perTxLimit;
        uint256 dailyLimit;
        uint256 approvalThreshold;
        uint256 dailySpent;
        uint256 lastResetTimestamp;
        uint256 openPendingCount;
    }

    struct PendingRequest {
        address vaultOwner;
        address vendor;
        uint256 amount;
        string purpose;
        RequestStatus status;
    }

    IERC20 public immutable usdc;
    uint256 public nextRequestId = 1;

    mapping(address => VaultConfig) public vaults;
    mapping(address => mapping(address => bool)) public allowlistedVendors;
    mapping(uint256 => PendingRequest) public pendingRequests;

    event VaultConfigured(
        address indexed vaultOwner,
        address indexed agent,
        uint256 perTxLimit,
        uint256 dailyLimit,
        uint256 approvalThreshold
    );
    event Deposited(address indexed vaultOwner, address indexed sender, uint256 amount);
    event Withdrawn(address indexed vaultOwner, address indexed to, uint256 amount);
    event AgentPaused(address indexed vaultOwner);
    event VendorAllowlisted(address indexed vaultOwner, address indexed vendor, bool allowed);
    event AgentPaymentExecuted(
        address indexed vaultOwner,
        address indexed vendor,
        uint256 amount,
        string purpose,
        uint256 timestamp
    );
    event ApprovalRequested(
        uint256 indexed requestId,
        address indexed vaultOwner,
        address indexed vendor,
        uint256 amount,
        string purpose
    );
    event RequestResolved(uint256 indexed requestId, address indexed vaultOwner, bool approved);

    constructor(
        address _usdc,
        address _defaultAgent,
        uint256 _perTxLimit,
        uint256 _dailyLimit,
        uint256 _approvalThreshold
    ) {
        require(_usdc != address(0) && _defaultAgent != address(0), "Zero address");
        _validateLimits(_perTxLimit, _dailyLimit, _approvalThreshold);
        usdc = IERC20(_usdc);

        vaults[msg.sender] = VaultConfig({
            agent: _defaultAgent,
            balance: 0,
            perTxLimit: _perTxLimit,
            dailyLimit: _dailyLimit,
            approvalThreshold: _approvalThreshold,
            dailySpent: 0,
            lastResetTimestamp: block.timestamp,
            openPendingCount: 0
        });

        emit VaultConfigured(msg.sender, _defaultAgent, _perTxLimit, _dailyLimit, _approvalThreshold);
    }

    function _validateLimits(
        uint256 _perTxLimit,
        uint256 _dailyLimit,
        uint256 _approvalThreshold
    ) internal pure {
        require(
            _perTxLimit > 0 && _perTxLimit <= _dailyLimit && _approvalThreshold <= _perTxLimit,
            "Invalid limits"
        );
    }

    function configureVault(
        address _agent,
        uint256 _perTxLimit,
        uint256 _dailyLimit,
        uint256 _approvalThreshold
    ) external {
        require(_agent != address(0), "Zero agent");
        _validateLimits(_perTxLimit, _dailyLimit, _approvalThreshold);

        VaultConfig storage v = vaults[msg.sender];
        v.agent = _agent;
        v.perTxLimit = _perTxLimit;
        v.dailyLimit = _dailyLimit;
        v.approvalThreshold = _approvalThreshold;
        if (v.lastResetTimestamp == 0) {
            v.lastResetTimestamp = block.timestamp;
        }

        emit VaultConfigured(msg.sender, _agent, _perTxLimit, _dailyLimit, _approvalThreshold);
    }

    function deposit(uint256 amount) external nonReentrant {
        require(amount > 0, "Amount must be > 0");
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        vaults[msg.sender].balance += amount;
        emit Deposited(msg.sender, msg.sender, amount);
    }

    function depositFor(address vaultOwner, uint256 amount) external nonReentrant {
        require(vaultOwner != address(0) && amount > 0, "Invalid deposit");
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        vaults[vaultOwner].balance += amount;
        emit Deposited(vaultOwner, msg.sender, amount);
    }

    function withdraw(uint256 amount, address to) external nonReentrant {
        require(to != address(0) && amount > 0, "Invalid withdraw");
        VaultConfig storage v = vaults[msg.sender];
        require(v.balance >= amount, "Insufficient vault balance");
        v.balance -= amount;
        usdc.safeTransfer(to, amount);
        emit Withdrawn(msg.sender, to, amount);
    }

    function pauseAgent() external {
        VaultConfig storage v = vaults[msg.sender];
        require(v.agent != address(0), "Agent not active");
        v.agent = address(0);
        emit AgentPaused(msg.sender);
    }

    function setAgent(address _agent) external {
        require(_agent != address(0), "Zero agent");
        VaultConfig storage v = vaults[msg.sender];
        require(v.perTxLimit > 0, "Configure vault first");
        v.agent = _agent;
        emit VaultConfigured(msg.sender, _agent, v.perTxLimit, v.dailyLimit, v.approvalThreshold);
    }

    function setVendorAllowlist(address vendor, bool allowed) external {
        require(vendor != address(0), "Zero vendor");
        allowlistedVendors[msg.sender][vendor] = allowed;
        emit VendorAllowlisted(msg.sender, vendor, allowed);
    }

    function setLimits(uint256 _perTxLimit, uint256 _dailyLimit, uint256 _approvalThreshold) external {
        _validateLimits(_perTxLimit, _dailyLimit, _approvalThreshold);
        VaultConfig storage v = vaults[msg.sender];
        require(v.lastResetTimestamp != 0, "Configure vault first");
        v.perTxLimit = _perTxLimit;
        v.dailyLimit = _dailyLimit;
        v.approvalThreshold = _approvalThreshold;
        emit VaultConfigured(msg.sender, v.agent, _perTxLimit, _dailyLimit, _approvalThreshold);
    }

    function executeAgentPayment(
        address vaultOwner,
        address vendor,
        uint256 amount,
        string calldata purpose
    ) external nonReentrant returns (bool executedImmediately, uint256 requestId) {
        VaultConfig storage v = vaults[vaultOwner];
        require(v.agent != address(0) && msg.sender == v.agent, "Only AI agent");
        require(allowlistedVendors[vaultOwner][vendor], "Vendor not allowlisted");
        require(bytes(purpose).length > 0, "Empty purpose");
        require(amount > 0 && amount <= v.perTxLimit, "Exceeds per-tx limit");

        if (block.timestamp >= v.lastResetTimestamp + 1 days) {
            v.dailySpent = 0;
            v.lastResetTimestamp = block.timestamp;
        }
        require(v.dailySpent + amount <= v.dailyLimit, "Exceeds daily limit");

        if (amount > v.approvalThreshold) {
            require(v.openPendingCount < MAX_OPEN_PENDING, "Too many pending requests");
            v.openPendingCount++;
            requestId = nextRequestId++;
            pendingRequests[requestId] = PendingRequest({
                vaultOwner: vaultOwner,
                vendor: vendor,
                amount: amount,
                purpose: purpose,
                status: RequestStatus.Pending
            });
            emit ApprovalRequested(requestId, vaultOwner, vendor, amount, purpose);
            return (false, requestId);
        }

        require(v.balance >= amount, "Insufficient vault balance");
        v.balance -= amount;
        v.dailySpent += amount;
        usdc.safeTransfer(vendor, amount);
        emit AgentPaymentExecuted(vaultOwner, vendor, amount, purpose, block.timestamp);
        return (true, 0);
    }

    function approvePendingPayment(uint256 requestId) external nonReentrant {
        PendingRequest storage req = pendingRequests[requestId];
        require(req.status == RequestStatus.Pending, "Not pending");
        require(msg.sender == req.vaultOwner, "Not vault owner");

        VaultConfig storage v = vaults[msg.sender];
        require(allowlistedVendors[msg.sender][req.vendor], "Vendor not allowlisted");
        require(req.amount <= v.perTxLimit, "Exceeds per-tx limit");

        if (block.timestamp >= v.lastResetTimestamp + 1 days) {
            v.dailySpent = 0;
            v.lastResetTimestamp = block.timestamp;
        }
        require(v.dailySpent + req.amount <= v.dailyLimit, "Exceeds daily limit");
        require(v.balance >= req.amount, "Insufficient vault balance");

        req.status = RequestStatus.Approved;
        v.openPendingCount--;
        v.balance -= req.amount;
        v.dailySpent += req.amount;
        usdc.safeTransfer(req.vendor, req.amount);

        emit RequestResolved(requestId, msg.sender, true);
        emit AgentPaymentExecuted(msg.sender, req.vendor, req.amount, req.purpose, block.timestamp);
    }

    function rejectPendingPayment(uint256 requestId) external {
        PendingRequest storage req = pendingRequests[requestId];
        require(req.status == RequestStatus.Pending, "Not pending");
        require(msg.sender == req.vaultOwner, "Not vault owner");

        req.status = RequestStatus.Rejected;
        vaults[msg.sender].openPendingCount--;
        emit RequestResolved(requestId, msg.sender, false);
    }
}
