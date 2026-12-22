// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/**
 * @title WorkPayRouter
 * @notice Handles upfront milestone escrow with moderator dispute resolution, plus instant tips & subscriptions.
 */
contract WorkPayRouter is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum MilestoneStatus {
        Funded,
        Submitted,
        Disputed,
        Released,
        Refunded
    }

    struct Milestone {
        address client;
        address worker;
        uint256 amount;
        string title;
        string deliverableUri;
        MilestoneStatus status;
    }

    IERC20 public immutable usdc;
    address public moderator;
    uint256 public nextMilestoneId = 1;
    mapping(uint256 => Milestone) public milestones;

    event ModeratorUpdated(address indexed moderator);
    event MilestoneCreated(uint256 indexed id, address indexed client, address indexed worker, uint256 amount, string title);
    event MilestoneCancelled(uint256 indexed id);
    event WorkSubmitted(uint256 indexed id, string deliverableUri);
    event DisputeRaised(uint256 indexed id, address indexed raisedBy, string reason);
    event DisputeResolved(uint256 indexed id, bool releasedToWorker);
    event PaymentReceipt(
        address indexed payer,
        address indexed recipient,
        uint256 amount,
        string paymentType,
        string memo,
        uint256 timestamp
    );

    constructor(address _usdc, address _moderator) Ownable(msg.sender) {
        require(_usdc != address(0) && _moderator != address(0), "Zero address");
        usdc = IERC20(_usdc);
        moderator = _moderator;
    }

    function setModerator(address _moderator) external onlyOwner {
        require(_moderator != address(0), "Zero moderator");
        moderator = _moderator;
        emit ModeratorUpdated(_moderator);
    }

    function createMilestone(
        address worker,
        uint256 amount,
        string calldata title
    ) external nonReentrant returns (uint256 id) {
        require(worker != address(0) && worker != msg.sender, "Invalid worker");
        require(amount > 0, "Amount must be > 0");
        require(bytes(title).length > 0, "Empty title");

        usdc.safeTransferFrom(msg.sender, address(this), amount);

        id = nextMilestoneId++;
        milestones[id] = Milestone({
            client: msg.sender,
            worker: worker,
            amount: amount,
            title: title,
            deliverableUri: "",
            status: MilestoneStatus.Funded
        });

        emit MilestoneCreated(id, msg.sender, worker, amount, title);
    }

    function cancelFundedMilestone(uint256 id) external nonReentrant {
        Milestone storage m = milestones[id];
        require(msg.sender == m.worker, "Only worker");
        require(m.status == MilestoneStatus.Funded, "Not funded");

        m.status = MilestoneStatus.Refunded;
        usdc.safeTransfer(m.client, m.amount);
        emit MilestoneCancelled(id);
    }

    function submitWork(uint256 id, string calldata deliverableUri) external {
        Milestone storage m = milestones[id];
        require(msg.sender == m.worker, "Only worker");
        require(
            m.status == MilestoneStatus.Funded || m.status == MilestoneStatus.Submitted,
            "Cannot submit"
        );
        require(bytes(deliverableUri).length > 0, "Empty deliverable");
        m.deliverableUri = deliverableUri;
        m.status = MilestoneStatus.Submitted;
        emit WorkSubmitted(id, deliverableUri);
    }

    function approveAndRelease(uint256 id) external nonReentrant {
        Milestone storage m = milestones[id];
        require(msg.sender == m.client, "Only client");
        require(
            m.status == MilestoneStatus.Funded ||
                m.status == MilestoneStatus.Submitted ||
                m.status == MilestoneStatus.Disputed,
            "Cannot release"
        );

        m.status = MilestoneStatus.Released;
        usdc.safeTransfer(m.worker, m.amount);
        emit PaymentReceipt(m.client, m.worker, m.amount, "MILESTONE", m.title, block.timestamp);
    }

    function raiseDispute(uint256 id, string calldata reason) external {
        Milestone storage m = milestones[id];
        require(msg.sender == m.worker || msg.sender == m.client, "Not participant");
        require(
            m.status == MilestoneStatus.Funded || m.status == MilestoneStatus.Submitted,
            "Cannot dispute"
        );
        require(bytes(reason).length > 0, "Empty reason");
        m.status = MilestoneStatus.Disputed;
        emit DisputeRaised(id, msg.sender, reason);
    }

    function resolveDispute(uint256 id, bool releaseToWorker) external nonReentrant {
        require(msg.sender == moderator, "Only moderator");
        Milestone storage m = milestones[id];
        require(m.status == MilestoneStatus.Disputed, "Not disputed");

        if (releaseToWorker) {
            m.status = MilestoneStatus.Released;
            usdc.safeTransfer(m.worker, m.amount);
            emit PaymentReceipt(m.client, m.worker, m.amount, "DISPUTE_RELEASE", m.title, block.timestamp);
        } else {
            m.status = MilestoneStatus.Refunded;
            usdc.safeTransfer(m.client, m.amount);
        }
        emit DisputeResolved(id, releaseToWorker);
    }

    function sendTip(address recipient, uint256 amount, string calldata memo) external nonReentrant {
        require(recipient != address(0) && recipient != msg.sender && amount > 0, "Invalid tip");
        usdc.safeTransferFrom(msg.sender, recipient, amount);
        emit PaymentReceipt(msg.sender, recipient, amount, "TIP", memo, block.timestamp);
    }

    function subscribe(address creator, uint256 amount, string calldata tierName) external nonReentrant {
        require(creator != address(0) && creator != msg.sender && amount > 0, "Invalid subscription");
        require(bytes(tierName).length > 0, "Empty tier");
        usdc.safeTransferFrom(msg.sender, creator, amount);
        emit PaymentReceipt(msg.sender, creator, amount, "SUBSCRIPTION", tierName, block.timestamp);
    }
}
