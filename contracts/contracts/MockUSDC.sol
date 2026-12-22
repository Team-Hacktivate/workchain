// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/**
 * @title MockUSDC
 * @notice Testnet-only 6-decimal USDC with a public faucet for Base Sepolia demos.
 */
contract MockUSDC is ERC20 {
    uint256 public constant MAX_FAUCET_AMOUNT = 10_000 * 1e6;

    constructor() ERC20("WorkChain Testnet USDC", "USDC") {
        _mint(msg.sender, 1_000_000 * 1e6);
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function faucet(uint256 amount) external {
        require(amount > 0 && amount <= MAX_FAUCET_AMOUNT, "Invalid faucet amount");
        _mint(msg.sender, amount);
    }
}
