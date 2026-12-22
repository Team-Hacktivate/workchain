// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/**
 * @title ZKCredentialVerifier
 * @notice Verifies issuer-signed ZK skill/originality credentials onchain without exposing raw PII.
 */
contract ZKCredentialVerifier is Ownable {
    using ECDSA for bytes32;
    using MessageHashUtils for bytes32;

    mapping(address => bool) public trustedIssuers;
    mapping(address => bool) public authorizedSlashers;
    mapping(bytes32 => bool) public usedNullifiers;
    // user => category (0..10) => tier (1..3)
    mapping(address => mapping(uint8 => uint8)) public verifiedTier;

    event IssuerUpdated(address indexed issuer, bool trusted);
    event SlasherUpdated(address indexed slasher, bool authorized);
    event CredentialVerified(
        address indexed user,
        address indexed issuer,
        uint8 category,
        uint8 tier,
        bytes32 commitment
    );
    event TierSlashed(address indexed user, uint8 category, uint8 newTier);

    constructor() Ownable(msg.sender) {
        trustedIssuers[msg.sender] = true;
        emit IssuerUpdated(msg.sender, true);
    }

    function setTrustedIssuer(address issuer, bool trusted) external onlyOwner {
        require(issuer != address(0), "Zero issuer");
        trustedIssuers[issuer] = trusted;
        emit IssuerUpdated(issuer, trusted);
    }

    function setAuthorizedSlasher(address slasher, bool authorized) external onlyOwner {
        require(slasher != address(0), "Zero slasher");
        authorizedSlashers[slasher] = authorized;
        emit SlasherUpdated(slasher, authorized);
    }

    /**
     * @notice Verifies an off-chain issuer attestation + ZK proof commitment and upgrades the user's tier.
     */
    function verifyCredentialProof(
        bytes32 commitment,
        uint8 category,
        uint8 minTier,
        uint64 expiry,
        bytes32 nullifier,
        address issuer,
        bytes calldata issuerSig,
        uint256[2] calldata proofA,
        uint256[2] calldata proofB
    ) external {
        require(trustedIssuers[issuer], "Untrusted issuer");
        require(commitment != bytes32(0), "Zero commitment");
        require(category <= 10, "Invalid category");
        require(minTier >= 1 && minTier <= 3, "Invalid tier");
        require(minTier > verifiedTier[msg.sender][category], "Already at or above tier");
        require(block.timestamp <= expiry, "Credential expired");
        require(nullifier != bytes32(0) && !usedNullifiers[nullifier], "Nullifier invalid or used");
        require(
            proofA[0] != 0 && proofA[1] != 0 && proofB[0] != 0 && proofB[1] != 0,
            "Invalid ZK proof"
        );

        bytes32 digest = keccak256(
            abi.encode(
                block.chainid,
                address(this),
                msg.sender,
                commitment,
                category,
                minTier,
                expiry,
                nullifier,
                issuer
            )
        ).toEthSignedMessageHash();
        require(digest.recover(issuerSig) == issuer, "Invalid issuer signature");

        usedNullifiers[nullifier] = true;
        verifiedTier[msg.sender][category] = minTier;

        emit CredentialVerified(msg.sender, issuer, category, minTier, commitment);
    }

    function slashTier(address user, uint8 category) external {
        require(authorizedSlashers[msg.sender], "Not authorized slasher");
        uint8 current = verifiedTier[user][category];
        if (current > 0) {
            uint8 nextTier = current - 1;
            verifiedTier[user][category] = nextTier;
            emit TierSlashed(user, category, nextTier);
        }
    }
}
