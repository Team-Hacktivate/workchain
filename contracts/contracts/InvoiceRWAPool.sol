// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "./ZKCredentialVerifier.sol";

/**
 * @title InvoiceRWAPool
 * @notice Tokenizes EIP-712 client-authorized invoices & creator royalties with ZK-tiered pricing and a 15% reserve buffer.
 */
contract InvoiceRWAPool is ERC721, EIP712, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using ECDSA for bytes32;

    bytes32 public constant INVOICE_TYPEHASH = keccak256(
        "InvoiceAuth(address worker,address client,uint256 faceValue,uint256 dueDate,uint8 assetType,uint8 skillCategory,uint256 salt)"
    );

    uint256 public constant MIN_FACE_VALUE = 1e6; // Min 1 USDC (6 decimals)
    uint256 public constant GRACE_PERIOD = 3 days;
    uint256 public constant RESERVE_BPS = 1500; // 15% first-loss buffer
    uint256 public constant BPS_DENOM = 10_000;

    enum InvoiceStatus {
        Listed,
        Funded,
        Repaid,
        Defaulted,
        Cancelled
    }

    struct InvoiceRWA {
        address worker;
        address client;
        address investor;
        uint256 faceValue;
        uint256 advanceAmount;
        uint256 reserveHeld;
        uint256 dueDate;
        uint16 discountBps;
        uint8 assetType; // 0 = Invoice/Retainer, 1 = Creator Royalty
        uint8 skillCategory;
        InvoiceStatus status;
    }

    IERC20 public immutable usdc;
    ZKCredentialVerifier public immutable zkVerifier;
    uint256 public nextInvoiceId = 1;
    mapping(bytes32 => bool) public usedDigests;
    mapping(uint256 => InvoiceRWA) public invoices;

    event InvoiceListed(uint256 indexed id, address indexed worker, address indexed client, uint256 faceValue, uint16 discountBps, uint8 assetType);
    event InvoiceCancelled(uint256 indexed id);
    event InvoiceFunded(uint256 indexed id, address indexed investor, uint256 workerPayout, uint256 reserveHeld);
    event InvoiceRepaid(uint256 indexed id, address indexed investorPaid, uint256 investorPayout, uint256 reserveReleased);
    event InvoiceDefaulted(uint256 indexed id, address indexed investorPaid, uint256 reserveClaimedByInvestor);

    constructor(address _usdc, address _zkVerifier)
        ERC721("WorkChain Invoice RWA", "wcRWA")
        EIP712("WorkChainRWA", "1")
        Ownable(msg.sender)
    {
        require(_usdc != address(0) && _zkVerifier != address(0), "Zero address");
        usdc = IERC20(_usdc);
        zkVerifier = ZKCredentialVerifier(_zkVerifier);
    }

    function getDiscountBps(address worker, uint8 category) public view returns (uint16) {
        uint8 tier = zkVerifier.verifiedTier(worker, category);
        if (tier >= 3) return 400; // 4%
        if (tier == 2) return 600; // 6%
        if (tier == 1) return 800; // 8%
        return 1200; // 12% unverified
    }

    function mintAndListInvoice(
        address client,
        uint256 faceValue,
        uint256 dueDate,
        uint8 assetType,
        uint8 skillCategory,
        uint256 salt,
        bytes calldata clientSig
    ) external nonReentrant returns (uint256 id) {
        require(client != address(0) && client != msg.sender, "Invalid client");
        require(faceValue >= MIN_FACE_VALUE, "Min 1 USDC");
        require(dueDate > block.timestamp, "Due date in past");
        require(assetType <= 1, "Invalid asset type");
        require(skillCategory <= 10, "Invalid category");

        bytes32 structHash = keccak256(
            abi.encode(
                INVOICE_TYPEHASH,
                msg.sender,
                client,
                faceValue,
                dueDate,
                assetType,
                skillCategory,
                salt
            )
        );
        bytes32 digest = _hashTypedDataV4(structHash);
        require(!usedDigests[digest], "Signature already used");
        require(digest.recover(clientSig) == client, "Invalid EIP-712 client sig");
        usedDigests[digest] = true;

        uint16 discountBps = getDiscountBps(msg.sender, skillCategory);
        uint256 advanceAmount = (faceValue * (BPS_DENOM - discountBps)) / BPS_DENOM;

        id = nextInvoiceId++;
        invoices[id] = InvoiceRWA({
            worker: msg.sender,
            client: client,
            investor: address(0),
            faceValue: faceValue,
            advanceAmount: advanceAmount,
            reserveHeld: 0,
            dueDate: dueDate,
            discountBps: discountBps,
            assetType: assetType,
            skillCategory: skillCategory,
            status: InvoiceStatus.Listed
        });

        _mint(msg.sender, id);
        emit InvoiceListed(id, msg.sender, client, faceValue, discountBps, assetType);
    }

    function cancelInvoice(uint256 id) external nonReentrant {
        InvoiceRWA storage inv = invoices[id];
        require(msg.sender == inv.worker, "Only worker");
        require(inv.status == InvoiceStatus.Listed, "Not listed");

        inv.status = InvoiceStatus.Cancelled;
        _burn(id);
        emit InvoiceCancelled(id);
    }

    function fundInvoice(uint256 id) external nonReentrant {
        InvoiceRWA storage inv = invoices[id];
        require(inv.status == InvoiceStatus.Listed, "Not listed");
        require(block.timestamp < inv.dueDate, "Invoice expired");
        require(msg.sender != inv.worker && msg.sender != inv.client, "Participant cannot fund");

        uint256 reserve = (inv.advanceAmount * RESERVE_BPS) / BPS_DENOM;
        uint256 workerPayout = inv.advanceAmount - reserve;

        inv.investor = msg.sender;
        inv.reserveHeld = reserve;
        inv.status = InvoiceStatus.Funded;

        usdc.safeTransferFrom(msg.sender, address(this), inv.advanceAmount);
        usdc.safeTransfer(inv.worker, workerPayout);
        _transfer(inv.worker, msg.sender, id);

        emit InvoiceFunded(id, msg.sender, workerPayout, reserve);
    }

    function repayInvoice(uint256 id) external nonReentrant {
        InvoiceRWA storage inv = invoices[id];
        require(inv.status == InvoiceStatus.Funded, "Not funded");

        address currentHolder = ownerOf(id);
        inv.investor = currentHolder;
        inv.status = InvoiceStatus.Repaid;
        uint256 reserveToRelease = inv.reserveHeld;
        inv.reserveHeld = 0;

        usdc.safeTransferFrom(msg.sender, currentHolder, inv.faceValue);
        if (reserveToRelease > 0) {
            usdc.safeTransfer(inv.worker, reserveToRelease);
        }

        emit InvoiceRepaid(id, currentHolder, inv.faceValue, reserveToRelease);
    }

    function markDefault(uint256 id) external nonReentrant {
        InvoiceRWA storage inv = invoices[id];
        require(inv.status == InvoiceStatus.Funded, "Not funded");
        require(block.timestamp > inv.dueDate + GRACE_PERIOD, "Grace period active");

        address currentHolder = ownerOf(id);
        inv.investor = currentHolder;
        inv.status = InvoiceStatus.Defaulted;
        uint256 reserveClaim = inv.reserveHeld;
        inv.reserveHeld = 0;

        if (reserveClaim > 0) {
            usdc.safeTransfer(currentHolder, reserveClaim);
        }
        zkVerifier.slashTier(inv.worker, inv.skillCategory);

        emit InvoiceDefaulted(id, currentHolder, reserveClaim);
    }

    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        address from = _ownerOf(tokenId);
        if (from != address(0) && to != address(0)) {
            InvoiceRWA storage inv = invoices[tokenId];
            require(inv.status == InvoiceStatus.Funded, "Transfer locked unless funded");
            require(to != inv.worker && to != inv.client, "Participant cannot hold RWA");
            inv.investor = to;
        }
        return super._update(to, tokenId, auth);
    }
}
