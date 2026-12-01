// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/// @title LintToken
/// @notice LINT, the platform's token (18 decimals): it funds bounties and hunters' stakes, and pays rewards and fees.
/// @dev Deployed by the shop, which stays its owner for good: only `Shop.buy` mints. Burnable, so the
/// bounty manager can burn the stakes it holds.
contract LintToken is ERC20, ERC20Burnable, Ownable {
    /// @notice Creates the token, owned by its deployer: the shop.
    constructor() ERC20("Lint Token", "LINT") Ownable(msg.sender) {}

    /// @notice Creates new LINT. Only the owner, the shop, can call it.
    /// @param to The wallet that receives them.
    /// @param amount How many, in base units (18 decimals).
    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }
}
