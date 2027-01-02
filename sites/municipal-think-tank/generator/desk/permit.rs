// BOR-PERMIT-01 only: extraordinary circumstances, already-counted days.
// Remaining lead time, not permission to file. Negative means unsupported.
#[no_mangle]
pub extern "C" fn shortfall(days: i32, extraordinary: i32) -> i32 {
    let threshold = match extraordinary {
        0 => 3,
        1 => 5,
        _ => return -1,
    };
    if days < 0 {
        return -1;
    }
    (threshold - days).max(0)
}

#[test]
fn bounded_example() {
    for n in [i32::MIN, -1] {
        assert_eq!(shortfall(n, 1), -1);
    }
    assert_eq!(shortfall(5, 2), -1);
    assert_eq!((shortfall(4, 1), shortfall(5, 1)), (1, 0));
    assert_eq!((shortfall(2, 0), shortfall(3, 0)), (1, 0));
    assert_eq!(shortfall(i32::MAX, 1), 0);
}
