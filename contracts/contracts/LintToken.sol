// SPDX-License-Identifier: MIT
pragma solidity 0.8.34;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract LintToken is ERC20, ERC20Burnable, Ownable {

    constructor() ERC20("Lint Token", "LINT") Ownable(msg.sender) {
        
    }

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

}
