namespace WTF.Domain.Entities;

// A new row carries the item unless it says otherwise. The scaffold only maps the column (default 1 in the database), and an
// unset bool in code is false, so the constructor says it.
public partial class ItemBranchStock
{
    public ItemBranchStock()
    {
        IsStocked = true;
    }
}
